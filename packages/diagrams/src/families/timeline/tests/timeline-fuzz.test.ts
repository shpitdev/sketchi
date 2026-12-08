// Positive fixtures deliberately unwrap Results: failure here is invalid test/story data, not user input.
import {
	boundLabelWidth,
	getCanvasValidationIssues,
	type CanvasLineElement,
	type CanvasShapeElement,
	type CanvasTextElement,
	type CanvasSpec,
} from "@sketchi/drawing";
import { convertSceneToExcalidraw, validateExcalidrawScene } from "@sketchi/drawing/excalidraw";
import { Result } from "effect";
import { describe, expect, it } from "vitest";
import { renderDiagram } from "../../../family-registry";
import { parseTimelineDate, parseTimelineDiagram, type TimelineDiagram } from "../document";
import { readTimelineAxis, readTimelineGaps, readTimelineMomentGaps } from "../readout";

function timeline(events: unknown[], extra: Record<string, unknown> = {}) {
	return parseTimelineDiagram({ id: "t", title: "T", type: "timeline", events, ...extra }).pipe(
		Result.getOrThrow,
	);
}
const texts = (scene: CanvasSpec) =>
	scene.elements.filter((element): element is CanvasTextElement => element.type === "text");
const lines = (scene: CanvasSpec) =>
	scene.elements.filter((element): element is CanvasLineElement => element.type === "line");
const markers = (scene: CanvasSpec) =>
	scene.elements.filter((element): element is CanvasShapeElement => element.type === "node");
function box(element: CanvasTextElement) {
	const width = boundLabelWidth(element.text, element.fontSize, element.maxWidth ?? 160);
	const height = element.text.split("\n").length * element.fontSize * 1.35;
	return {
		left: element.x - width / 2,
		right: element.x + width / 2,
		top: element.y - height / 2,
		bottom: element.y + height / 2,
	};
}

/** Rows of a wrapped timeline: every row but the last ends in a continuation on each lane. */
const rows = (scene: CanvasSpec) =>
	lines(scene).filter((line) => line.id.startsWith("continue-out:0:")).length + 1;
/** Aspect of the hosted PNG, which frames the drawing 20px out instead of the scene's 40. */
const exportAspect = (scene: CanvasSpec) => (scene.width - 40) / (scene.height - 40);

const periodOf = (event: TimelineDiagram["events"][number]) => ({
	start: parseTimelineDate(event.date!)!.start,
	end: parseTimelineDate(event.end ?? event.date!)!.end,
});

/** Whether phases cover the chronology from its first start to its last, leaving no gap to break or cut. */
function phasesCoverEveryGap(diagram: TimelineDiagram) {
	const periods = diagram.events.map(periodOf);
	const last = Math.max(...periods.map((period) => period.start));
	let covered = Math.min(...periods.map((period) => period.start));
	for (const phase of diagram.events
		.filter((event) => event.end !== undefined)
		.map(periodOf)
		.toSorted((a, b) => a.start - b.start))
		if (phase.start <= covered) covered = Math.max(covered, phase.end);
	return covered > last;
}

/**
 * Deterministic pseudo-random timelines that mix clusters, ties, phases, lanes
 * and today, over `horizon` days, or hours as instants.
 */
function randomTimelines(count: number, horizon = 90, unit: "day" | "hour" = "day") {
	let seed = 20261017;
	const random = () => {
		seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
		return seed / 2_147_483_648;
	};
	const pick = <T>(values: readonly T[]) => values[Math.floor(random() * values.length)]!;
	const words = [
		"Beta",
		"Release",
		"Rollout",
		"Public beta milestone",
		"Launch announcement",
		"Review",
		"Migration window",
		"GA",
	];
	const day = (offset: number) =>
		unit === "day"
			? new Date(Date.UTC(2026, 0, 1 + offset)).toISOString().slice(0, 10)
			: new Date(Date.UTC(2026, 0, 1, offset)).toISOString();
	return Array.from({ length: count }, (_, index) => {
		const lanes = pick([[], [], ["Eng"], ["Eng", "Ops"], ["Eng", "Ops", "Sales"]]);
		const offsets = Array.from({ length: 3 }, () => Math.floor((random() * horizon * 2) / 3));
		const events = Array.from({ length: 2 + Math.floor(random() * 11) }, (_, event) => {
			const start =
				random() < 0.6 ? pick(offsets) + Math.floor(random() * 3) : Math.floor(random() * horizon);
			const span = random() < 0.25;
			return {
				id: `e${event}`,
				label: pick(words),
				date: day(start),
				...(span ? { end: day(start + 1 + Math.floor(random() * 30)) } : {}),
				...(!span && random() < 0.2 ? { kind: "milestone" } : {}),
				...(lanes.length ? { lane: pick(lanes) } : {}),
				...(random() < 0.3
					? { description: pick(["Preserve all details of the product rollout.", "Short note."]) }
					: {}),
			};
		});
		return timeline(events, {
			id: `fuzz-${horizon}${unit[0]}-${index}`,
			...(lanes.length ? { lanes } : {}),
			...(random() < 0.3 ? { today: day(Math.floor(random() * horizon)) } : {}),
		});
	});
}

const momentsOf = (diagram: TimelineDiagram) =>
	new Map<string, { start: number; end?: number }>(
		diagram.events.map((event) => {
			const { start, end } = periodOf(event);
			return [event.id, event.end === undefined ? { start } : { start, end }];
		}),
	);

/** Labels never overlap each other, no stem or axis runs through a label, and each date sits by its stem. */
function readableProblems(scene: CanvasSpec): string[] {
	const problems: string[] = [];
	const boxes = texts(scene).map((element) => ({ id: element.id, ...box(element) }));
	for (const [index, a] of boxes.entries())
		for (const b of boxes.slice(index + 1))
			if (!(a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top))
				problems.push(`text-overlap: ${a.id} overlaps ${b.id}`);
	for (const line of lines(scene)) {
		if (line.id.startsWith("today:")) continue;
		const [start, end] = [line.points[0], line.points[line.points.length - 1]!];
		for (const label of boxes) {
			const crosses =
				start.x === end.x
					? start.x > label.left &&
						start.x < label.right &&
						Math.max(start.y, end.y) > label.top + 1 &&
						Math.min(start.y, end.y) < label.bottom - 1
					: start.y > label.top &&
						start.y < label.bottom &&
						Math.max(start.x, end.x) > label.left &&
						Math.min(start.x, end.x) < label.right;
			if (crosses) problems.push(`line-crosses-text: ${line.id} crosses ${label.id}`);
		}
	}
	// Each date sits nearer its own stem than any other stem on the same axis.
	const stems = lines(scene).filter((line) => line.id.startsWith("stem:"));
	for (const caption of texts(scene).filter((element) => element.id.startsWith("date:"))) {
		const own = stems.find((stem) => stem.id === `stem:${caption.id.slice("date:".length)}`)!;
		const distance = (stem: CanvasLineElement) => Math.abs(caption.x - stem.points[0].x);
		for (const other of stems)
			if (
				other !== own &&
				Math.abs(other.points[0].y - own.points[0].y) < 30 &&
				distance(own) >= distance(other)
			)
				problems.push(`date-off-stem: ${caption.id} sits nearer ${other.id}`);
	}
	return problems;
}

/** Every gap without a break mark is drawn at one shared scale. */
function scaleProblems(diagram: TimelineDiagram, scene: CanvasSpec): string[] {
	const moments = new Map(
		diagram.events.map((event) => [
			event.id,
			{
				start: parseTimelineDate(event.date!)!.start,
				...(event.end ? { end: parseTimelineDate(event.end)!.end } : {}),
			},
		]),
	);
	const gaps = readTimelineGaps(scene, moments).filter((gap) => !gap.broken);
	const rate = gaps[0] && gaps[0].drawn / gaps[0].elapsed;
	return gaps.flatMap((gap) =>
		Math.abs(gap.drawn / gap.elapsed / rate! - 1) < 1e-6
			? []
			: [`off-scale: ${gap.from} → ${gap.to}`],
	);
}

/**
 * Gaps between moments on any lane are drawn in elapsed order, broken or not,
 * and every break states, rounded, the time of the gap it stands in.
 */
function gapProblems(diagram: TimelineDiagram, scene: CanvasSpec): string[] {
	const problems: string[] = [];
	const gaps = readTimelineMomentGaps(scene, momentsOf(diagram));
	// A break that makes room for crowded neighbors stretches its gap past the
	// shared scale instead of compressing it, so it stays out of the order.
	const rate = Math.max(
		0,
		...gaps.filter((gap) => !gap.breaks.length).map((gap) => gap.drawn / gap.elapsed),
	);
	const ordered = gaps.filter(
		(gap) => !gap.breaks.length || !rate || gap.drawn <= gap.elapsed * rate * 1.01,
	);
	for (const longer of ordered)
		for (const shorter of ordered)
			if (longer.elapsed > shorter.elapsed) {
				const name = `${longer.from} → ${longer.to} against ${shorter.from} → ${shorter.to}`;
				if (longer.drawn < shorter.drawn - 1e-6) problems.push(`gap-order: ${name}`);
				// Half again the time beside a break draws visibly longer.
				else if (
					longer.elapsed >= 1.5 * shorter.elapsed &&
					(longer.breaks.length || shorter.breaks.length) &&
					longer.drawn - shorter.drawn < 12 - 1e-6
				)
					problems.push(`gap-too-close: ${name}`);
			}
	for (const lane of readTimelineAxis(scene))
		for (const mark of lane.breaks)
			if (mark.duration === undefined) problems.push(`break-unlabeled: "${mark.label}"`);
	const bars = readTimelineAxis(scene).flatMap((lane) =>
		[...lane.markers.values()].flatMap((marker) =>
			marker.end === undefined ? [] : [{ start: marker.start, end: marker.end }],
		),
	);
	for (const gap of gaps)
		for (const mark of gap.breaks) {
			if (mark.duration === undefined) continue;
			const ratio = mark.duration / gap.elapsed;
			const name = `${gap.from} → ${gap.to} labeled "${mark.label}"`;
			if (ratio >= 1.25) problems.push(`break-label-long: ${name}`);
			// A Today line, a phase's label stem or a second break splits the gap, so
			// its label states a part of it.
			const split =
				gap.today ||
				gap.breaks.length > 1 ||
				bars.some((bar) => bar.start < mark.at && bar.end > mark.at);
			if (!split && ratio <= 0.75) problems.push(`break-label-short: ${name}`);
		}
	return problems;
}

/**
 * Breaks stay clear of every point marker, on any lane, and never fall between
 * simultaneous markers. A marker shares a bar only when it is dated inside that phase.
 */
function markerProblems(diagram: TimelineDiagram, scene: CanvasSpec): string[] {
	const problems: string[] = [];
	const lanes = readTimelineAxis(scene);
	const nodes = new Map(
		markers(scene).map((element) => [element.nodeId.slice("event:".length), element]),
	);
	const events = new Map(diagram.events.map((event) => [event.id, event]));
	const points = lanes.flatMap((lane) =>
		[...lane.markers].flatMap(([id, marker]) =>
			marker.end === undefined
				? [
						{
							id,
							at: marker.start,
							half: nodes.get(id)!.width / 2,
							time: periodOf(events.get(id)!).start,
						},
					]
				: [],
		),
	);
	for (const { at } of lanes.flatMap((lane) => lane.breaks)) {
		for (const point of points)
			if (Math.abs(point.at - at) < point.half + 7)
				problems.push(`break-crosses-marker: a break at ${at.toFixed(1)} crosses ${point.id}`);
		for (const time of new Set(points.map((point) => point.time)))
			if (
				new Set(points.filter((point) => point.time === time).map((point) => point.at < at)).size >
				1
			)
				problems.push(`break-splits-tie: a break splits the markers at ${time}`);
	}
	const axisYs = lines(scene)
		.filter((line) => line.id.startsWith("axis:"))
		.map((line) => line.points[0].y);
	// The axis a marker hangs from: the nearest at or above its center.
	const axisOf = (node: CanvasShapeElement) =>
		Math.max(...axisYs.filter((y) => y <= node.y + node.height / 2 + 0.5));
	const apart = (point: CanvasShapeElement, bar: CanvasShapeElement) =>
		point.x >= bar.x + bar.width - 0.5 || bar.x >= point.x + point.width - 0.5;
	for (const lane of lanes) {
		const ids = [...lane.markers.keys()];
		const barIds = ids.filter((id) => events.get(id)!.end !== undefined);
		const pointIds = ids.filter((id) => events.get(id)!.end === undefined);
		const unrelated = (pointId: string, barId: string) => {
			const time = periodOf(events.get(pointId)!).start;
			const phase = periodOf(events.get(barId)!);
			return time < phase.start || time >= phase.end;
		};
		// When an unrelated marker spans a phase's x-range, every phase on that lane leaves the axis.
		const crowded = barIds.some((barId) =>
			pointIds.some(
				(id) =>
					unrelated(id, barId) &&
					axisOf(nodes.get(id)!) === axisOf(nodes.get(barId)!) &&
					!apart(nodes.get(id)!, nodes.get(barId)!),
			),
		);
		if (crowded)
			for (const barId of barIds) {
				const bar = nodes.get(barId)!;
				if (axisYs.some((y) => Math.abs(bar.y + bar.height / 2 - y) < 0.5))
					problems.push(`phase-on-crowded-axis: ${barId}`);
			}
		for (const barId of barIds)
			for (const pointId of pointIds) {
				const bar = nodes.get(barId)!;
				const point = nodes.get(pointId)!;
				if (
					unrelated(pointId, barId) &&
					!apart(point, bar) &&
					point.y < bar.y + bar.height - 0.5 &&
					bar.y < point.y + point.height - 0.5
				)
					problems.push(`marker-on-unrelated-phase: ${pointId} on ${barId}`);
			}
	}
	return problems;
}

/** Every promise a dated timeline's layout makes, read from its scene. Each problem starts with its kind. */
function timelineProblems(diagram: TimelineDiagram, scene: CanvasSpec): string[] {
	return [
		...readableProblems(scene),
		...scaleProblems(diagram, scene),
		...markerProblems(diagram, scene),
		...gapProblems(diagram, scene),
		// A single row stays within the cap unless phases cover every gap, so nothing may break or wrap.
		...(rows(scene) === 1 && !phasesCoverEveryGap(diagram) && exportAspect(scene) > 3.5 + 0.02
			? [`too-wide: ${exportAspect(scene).toFixed(2)} for one row`]
			: []),
	];
}

function expectReadableTimeline(diagram: TimelineDiagram): CanvasSpec {
	const scene = renderDiagram(diagram).pipe(Result.getOrThrow);
	expect(getCanvasValidationIssues(scene), diagram.id).toEqual([]);
	expect(validateExcalidrawScene(convertSceneToExcalidraw(scene)).issues, diagram.id).toEqual([]);
	expect(timelineProblems(diagram, scene), diagram.id).toEqual([]);
	return scene;
}

describe("timeline layout", () => {
	it("keeps every promise across generated timelines", () => {
		for (const diagram of [
			...randomTimelines(160),
			...randomTimelines(80, 2000),
			...randomTimelines(40, 2000, "hour"),
		])
			expectReadableTimeline(diagram);
	});
});
