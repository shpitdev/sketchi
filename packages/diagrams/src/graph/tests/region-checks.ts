import {
	AXIS_ALIGNED_EPSILON,
	type AxisAlignedSegment,
	boundLabelWidth,
	type CanvasFrameElement,
	canvasFrameNameBox,
	type CanvasShapeElement,
	type CanvasSpec,
	type CanvasTextElement,
	GROUP_OUTLINE_CLEARANCE,
	segmentCrossesBoundsInterior,
	segmentOverlapLength,
	segmentsFromPoints,
	wrappedLabelWidth,
	wrapTextToWidth,
} from "@sketchi/drawing";

/**
 * How a scene's group frames, swimlanes and zones read, for the fuzz suites:
 * members inside their region, routes and labels clear of the others.
 */

interface Box {
	readonly x: number;
	readonly y: number;
	readonly width: number;
	readonly height: number;
}

function inside(inner: Box, outer: Box): boolean {
	return (
		inner.x >= outer.x - AXIS_ALIGNED_EPSILON &&
		inner.y >= outer.y - AXIS_ALIGNED_EPSILON &&
		inner.x + inner.width <= outer.x + outer.width + AXIS_ALIGNED_EPSILON &&
		inner.y + inner.height <= outer.y + outer.height + AXIS_ALIGNED_EPSILON
	);
}

function overlap(a: Box, b: Box): boolean {
	return (
		a.x < b.x + b.width - AXIS_ALIGNED_EPSILON &&
		b.x < a.x + a.width - AXIS_ALIGNED_EPSILON &&
		a.y < b.y + b.height - AXIS_ALIGNED_EPSILON &&
		b.y < a.y + a.height - AXIS_ALIGNED_EPSILON
	);
}

function outline(box: Box): AxisAlignedSegment[] {
	const { x, y, width, height } = box;
	return segmentsFromPoints([
		{ x, y },
		{ x: x + width, y },
		{ x: x + width, y: y + height },
		{ x, y: y + height },
		{ x, y },
	]);
}

export interface GroupRegionIssue {
	readonly code:
		| "frames-overlap"
		| "label-crossed"
		| "label-covered"
		| "member-outside-frame"
		| "non-member-inside-frame"
		| "route-along-outline"
		| "route-leaves-group"
		| "route-through-group";
	readonly elementId: string;
	readonly message: string;
}

/**
 * How a scene's group frames read: every member inside its frame and every
 * other node outside it, frames (with their names) apart, no route through a
 * group neither end belongs to, a group's own routes inside it, no route along
 * an outline, and names clear of routes and free text.
 */
export function groupRegionIssues(scene: CanvasSpec): GroupRegionIssue[] {
	const frames = scene.elements.filter(
		(element): element is CanvasFrameElement => element.type === "frame",
	);
	if (frames.length === 0) return [];
	const issues: GroupRegionIssue[] = [];
	const nodes = scene.elements.flatMap((element) => (element.type === "node" ? [element] : []));
	// An edge that starts or ends at a composite's frame belongs to that frame too.
	const frameOfNode = new Map([
		...nodes.map((node) => [node.nodeId, node.frameId] as const),
		...frames.flatMap((frame) =>
			frame.nodeId === undefined ? [] : [[frame.nodeId, frame.id] as const],
		),
	]);
	const names = new Map(frames.map((frame) => [frame.id, canvasFrameNameBox(frame)]));
	const outlines = new Map(frames.map((frame) => [frame.id, outline(frame)]));
	for (const frame of frames) {
		for (const node of nodes) {
			if (node.frameId === frame.id && !inside(node, frame))
				issues.push({
					code: "member-outside-frame",
					elementId: node.id,
					message: `Node "${node.id}" lies outside its frame "${frame.id}".`,
				});
			if (node.frameId !== frame.id && overlap(node, frame))
				issues.push({
					code: "non-member-inside-frame",
					elementId: node.id,
					message: `Node "${node.id}" overlaps frame "${frame.id}" without belonging to it.`,
				});
		}
	}
	for (const [index, frame] of frames.entries()) {
		const band = {
			...frame,
			y: names.get(frame.id)!.y,
			height: frame.y + frame.height - names.get(frame.id)!.y,
		};
		for (const other of frames.slice(index + 1)) {
			const otherBand = {
				...other,
				y: names.get(other.id)!.y,
				height: other.y + other.height - names.get(other.id)!.y,
			};
			if (overlap(band, otherBand))
				issues.push({
					code: "frames-overlap",
					elementId: frame.id,
					message: `Frame "${frame.id}" overlaps frame "${other.id}".`,
				});
		}
	}
	for (const arrow of scene.elements) {
		if (arrow.type !== "arrow") continue;
		const segments = segmentsFromPoints(arrow.points);
		const ends = [frameOfNode.get(arrow.sourceNodeId), frameOfNode.get(arrow.targetNodeId)];
		for (const frame of frames) {
			const own = ends.includes(frame.id);
			if (!own && segments.some((segment) => segmentCrossesBoundsInterior(segment, frame)))
				issues.push({
					code: "route-through-group",
					elementId: arrow.id,
					message: `Arrow "${arrow.id}" passes through group "${frame.id}".`,
				});
			if (
				ends[0] === frame.id &&
				ends[1] === frame.id &&
				arrow.points.some((point) => !inside({ ...point, width: 0, height: 0 }, frame))
			)
				issues.push({
					code: "route-leaves-group",
					elementId: arrow.id,
					message: `Arrow "${arrow.id}" leaves its group "${frame.id}".`,
				});
			if (
				segments.some((segment) =>
					outlines
						.get(frame.id)!
						.some(
							(edge) =>
								edge.orientation === segment.orientation &&
								Math.abs(edge.staticCoordinate - segment.staticCoordinate) <
									GROUP_OUTLINE_CLEARANCE &&
								segmentOverlapLength(edge, segment) > GROUP_OUTLINE_CLEARANCE,
						),
				)
			)
				issues.push({
					code: "route-along-outline",
					elementId: arrow.id,
					message: `Arrow "${arrow.id}" runs along the outline of group "${frame.id}".`,
				});
			if (segments.some((segment) => segmentCrossesBoundsInterior(segment, names.get(frame.id)!)))
				issues.push({
					code: "label-crossed",
					elementId: arrow.id,
					message: `Arrow "${arrow.id}" crosses the name of group "${frame.id}".`,
				});
		}
	}
	for (const text of scene.elements) {
		if (text.type !== "text" || text.containerId) continue;
		const maxWidth = text.maxWidth ?? 160;
		const wrapped = wrapTextToWidth(text.text, maxWidth, text.fontSize);
		const width = wrappedLabelWidth(wrapped, text.fontSize, maxWidth);
		const height = wrapped.split("\n").length * text.fontSize * 1.35;
		const box = { x: text.x - width / 2, y: text.y - height / 2, width, height };
		for (const frame of frames) {
			if (
				overlap(box, names.get(frame.id)!) ||
				outlines.get(frame.id)!.some((edge) => segmentCrossesBoundsInterior(edge, box))
			)
				issues.push({
					code: "label-covered",
					elementId: text.id,
					message: `Text "${text.id}" covers the name or outline of group "${frame.id}".`,
				});
		}
	}
	return issues;
}

export interface LaneRegionIssue {
	readonly code:
		| "lane-missing"
		| "lanes-out-of-order"
		| "lanes-uneven"
		| "member-outside-lane"
		| "route-through-header"
		| "route-along-boundary"
		| "route-leaves-lanes"
		| "label-covered";
	readonly elementId: string;
	readonly message: string;
}

/**
 * How a scene's swimlanes read against the diagram that declares them: one
 * band per declared lane, in declared order, side by side and all one length;
 * every node inside its own lane's band and clear of its header; no route
 * across a header, along or hard beside a lane's outline, or out of the
 * lanes; and free text clear of headers and boundaries.
 */
export function laneRegionIssues(
	scene: CanvasSpec,
	diagram: {
		readonly lanes?: readonly { readonly id: string }[] | undefined;
		readonly nodes: readonly { readonly id: string; readonly lane?: string | undefined }[];
	},
): LaneRegionIssue[] {
	const lanes = diagram.lanes ?? [];
	if (lanes.length === 0) return [];
	const issues: LaneRegionIssue[] = [];
	const shapes = new Map(
		scene.elements.flatMap((element) =>
			element.type === "node" ? [[element.id, element] as const] : [],
		),
	);
	// Bands and headers draw in order, pool by pool, each pool's lanes in declared
	// order; a wrapped diagram draws its lanes again in each further pool.
	const bands = scene.elements.filter(
		(element): element is CanvasShapeElement =>
			element.type === "node" && element.rendererRole === "swimlane",
	);
	const headers = scene.elements.filter(
		(element): element is CanvasShapeElement =>
			element.type === "node" && element.rendererRole === "swimlane-header",
	);
	if (bands.length === 0 || bands.length % lanes.length !== 0 || headers.length !== bands.length)
		return [
			{
				code: "lane-missing",
				elementId: bands[0]?.id ?? "lanes",
				message: `Expected a band and a header for each of ${lanes.length} lanes in every pool, found ${bands.length} bands and ${headers.length} headers.`,
			},
		];
	const pools = Array.from({ length: bands.length / lanes.length }, (_, pool) => ({
		bands: bands.slice(pool * lanes.length, (pool + 1) * lanes.length),
		headers: headers.slice(pool * lanes.length, (pool + 1) * lanes.length),
	}));
	const drawn = pools.flatMap((pool) => pool.bands);
	const heads = pools.flatMap((pool) => pool.headers);
	// Rows stack down for a horizontal flow, columns run across for a vertical one.
	const first = pools[0]!.bands;
	const rows = first.length < 2 ? first[0]!.width >= first[0]!.height : first[1]!.y > first[0]!.y;
	const [along, across, length, breadth] = rows
		? (["x", "y", "width", "height"] as const)
		: (["y", "x", "height", "width"] as const);
	for (const { bands } of pools)
		for (const [index, band] of bands.entries()) {
			const previous = bands[index - 1];
			if (
				previous &&
				Math.abs(previous[across] + previous[breadth] - band[across]) > AXIS_ALIGNED_EPSILON
			)
				issues.push({
					code: "lanes-out-of-order",
					elementId: band.id,
					message: `Lane "${band.id}" does not follow "${previous.id}" directly.`,
				});
			if (
				Math.abs(band[along] - first[0]![along]) > AXIS_ALIGNED_EPSILON ||
				Math.abs(band[length] - first[0]![length]) > AXIS_ALIGNED_EPSILON
			)
				issues.push({
					code: "lanes-uneven",
					elementId: band.id,
					message: `Lane "${band.id}" does not run the same length as the others.`,
				});
		}
	const laneIndex = new Map(lanes.map((lane, index) => [lane.id, index]));
	for (const node of diagram.nodes) {
		const shape = shapes.get(`node:${node.id}`);
		const index = laneIndex.get(node.lane ?? "");
		if (!shape) continue;
		if (
			index === undefined ||
			!pools.some(
				({ bands, headers }) => inside(shape, bands[index]!) && !overlap(shape, headers[index]!),
			)
		)
			issues.push({
				code: "member-outside-lane",
				elementId: shape.id,
				message: `Node "${shape.id}" lies outside the body of its lane "${node.lane}".`,
			});
	}
	const pool = {
		x: Math.min(...drawn.map((band) => band.x)),
		y: Math.min(...drawn.map((band) => band.y)),
		width:
			Math.max(...drawn.map((band) => band.x + band.width)) -
			Math.min(...drawn.map((band) => band.x)),
		height:
			Math.max(...drawn.map((band) => band.y + band.height)) -
			Math.min(...drawn.map((band) => band.y)),
	};
	const boundaries = [...drawn.flatMap(outline), ...heads.flatMap(outline)];
	for (const arrow of scene.elements) {
		if (arrow.type !== "arrow") continue;
		const segments = segmentsFromPoints(arrow.points);
		if (
			segments.some((segment) => heads.some((head) => segmentCrossesBoundsInterior(segment, head)))
		)
			issues.push({
				code: "route-through-header",
				elementId: arrow.id,
				message: `Arrow "${arrow.id}" crosses a lane header.`,
			});
		if (
			segments.some((segment) =>
				boundaries.some(
					(edge) =>
						edge.orientation === segment.orientation &&
						Math.abs(edge.staticCoordinate - segment.staticCoordinate) < GROUP_OUTLINE_CLEARANCE &&
						segmentOverlapLength(edge, segment) > GROUP_OUTLINE_CLEARANCE,
				),
			)
		)
			issues.push({
				code: "route-along-boundary",
				elementId: arrow.id,
				message: `Arrow "${arrow.id}" runs along a lane boundary.`,
			});
		if (arrow.points.some((point) => !inside({ ...point, width: 0, height: 0 }, pool)))
			issues.push({
				code: "route-leaves-lanes",
				elementId: arrow.id,
				message: `Arrow "${arrow.id}" leaves the lanes.`,
			});
	}
	for (const text of scene.elements) {
		if (text.type !== "text" || text.containerId) continue;
		const maxWidth = text.maxWidth ?? 160;
		const wrapped = wrapTextToWidth(text.text, maxWidth, text.fontSize);
		const width = wrappedLabelWidth(wrapped, text.fontSize, maxWidth);
		const height = wrapped.split("\n").length * text.fontSize * 1.35;
		const box = { x: text.x - width / 2, y: text.y - height / 2, width, height };
		if (
			heads.some((head) => overlap(box, head)) ||
			boundaries.some((edge) => segmentCrossesBoundsInterior(edge, box))
		)
			issues.push({
				code: "label-covered",
				elementId: text.id,
				message: `Text "${text.id}" covers a lane header or boundary.`,
			});
	}
	return issues;
}

export interface ZoneRegionIssue {
	readonly code:
		| "zone-missing"
		| "member-outside-zone"
		| "non-member-inside-zone"
		| "zone-outside-parent"
		| "zones-overlap"
		| "label-covered"
		| "label-crossed"
		| "route-through-zone"
		| "route-leaves-zone"
		| "route-along-outline";
	readonly elementId: string;
	readonly message: string;
}

/** The groups and memberships a zoned scene was drawn from. */
export interface ZonedDiagram {
	readonly groups?:
		| readonly { readonly id: string; readonly parent?: string | undefined }[]
		| undefined;
	readonly nodes: readonly { readonly id: string; readonly group?: string | undefined }[];
}

/** Where a zone's label is painted: its stored width, one line tall. */
function labelBox(text: CanvasTextElement): Box {
	const width = boundLabelWidth(text.text, text.fontSize, text.maxWidth ?? 160);
	const height = text.fontSize * (text.lineHeight ?? 1.35);
	return { x: text.x - width / 2, y: text.y - height / 2, width, height };
}

/**
 * How a scene's zones read against the groups it was drawn from: a zone per
 * group, every member inside its zone and every other node outside it, each
 * zone inside its parent and apart from every zone it is not nested in, labels
 * clear of nodes, zones and free text, no route through a zone neither end
 * sits in, along an outline or across a label, and every route whose ends
 * share a zone inside it.
 */
export function zoneRegionIssues(scene: CanvasSpec, diagram: ZonedDiagram): ZoneRegionIssue[] {
	const groups = diagram.groups ?? [];
	const issues: ZoneRegionIssue[] = [];
	const zones = new Map(
		scene.elements.flatMap((element) =>
			element.type === "node" && element.rendererRole === "zone"
				? [[element.id, element] as const]
				: [],
		),
	);
	const labels = new Map(
		scene.elements.flatMap((element) =>
			element.type === "text" && element.id.startsWith("zone-label:")
				? [[element.id.slice("zone-label:".length), labelBox(element)] as const]
				: [],
		),
	);
	const parentOf = new Map(
		groups.flatMap((group) => (group.parent === undefined ? [] : [[group.id, group.parent]])),
	);
	const chain = (group: string | undefined) => {
		const ids: string[] = [];
		for (let id = group; id !== undefined && !ids.includes(id); id = parentOf.get(id)) ids.push(id);
		return ids;
	};
	const groupOf = new Map(diagram.nodes.map((node) => [node.id, node.group]));
	const held = new Set(diagram.nodes.flatMap((node) => chain(node.group)));
	const zoneOf = (id: string) => zones.get(`group:${id}`);
	for (const group of groups) {
		if (!held.has(group.id)) continue;
		if (!zoneOf(group.id) || !labels.has(group.id))
			issues.push({
				code: "zone-missing",
				elementId: `group:${group.id}`,
				message: `Group "${group.id}" draws no zone with a label.`,
			});
	}
	const drawn = groups.filter((group) => held.has(group.id) && zoneOf(group.id));
	const nodes = scene.elements.filter(
		(element): element is CanvasShapeElement =>
			element.type === "node" && element.rendererRole === undefined,
	);
	for (const node of nodes) {
		const around = new Set(chain(groupOf.get(node.nodeId)));
		for (const group of drawn) {
			const zone = zoneOf(group.id)!;
			if (around.has(group.id) && !inside(node, zone))
				issues.push({
					code: "member-outside-zone",
					elementId: node.id,
					message: `Node "${node.id}" lies outside its zone "${zone.id}".`,
				});
			if (!around.has(group.id) && overlap(node, zone))
				issues.push({
					code: "non-member-inside-zone",
					elementId: node.id,
					message: `Node "${node.id}" overlaps zone "${zone.id}" without belonging to it.`,
				});
			const label = labels.get(group.id);
			if (label && overlap(node, label))
				issues.push({
					code: "label-covered",
					elementId: node.id,
					message: `Node "${node.id}" covers the label of zone "${zone.id}".`,
				});
		}
	}
	for (const [index, group] of drawn.entries()) {
		const zone = zoneOf(group.id)!;
		const parent = parentOf.get(group.id);
		if (parent !== undefined && zoneOf(parent) && !inside(zone, zoneOf(parent)!))
			issues.push({
				code: "zone-outside-parent",
				elementId: zone.id,
				message: `Zone "${zone.id}" leaves its parent zone "group:${parent}".`,
			});
		for (const other of drawn.slice(index + 1)) {
			const otherZone = zoneOf(other.id)!;
			const nested = chain(group.id).includes(other.id) || chain(other.id).includes(group.id);
			if (!nested && overlap(zone, otherZone))
				issues.push({
					code: "zones-overlap",
					elementId: zone.id,
					message: `Zone "${zone.id}" overlaps zone "${otherZone.id}".`,
				});
			// A nested zone keeps clear of the label in its parent's header strip.
			for (const [inner, outer] of [
				[group, other],
				[other, group],
			] as const)
				if (
					chain(inner.id).includes(outer.id) &&
					labels.has(outer.id) &&
					overlap(zoneOf(inner.id)!, labels.get(outer.id)!)
				)
					issues.push({
						code: "label-covered",
						elementId: zoneOf(inner.id)!.id,
						message: `Zone "${zoneOf(inner.id)!.id}" covers the label of zone "${zoneOf(outer.id)!.id}".`,
					});
		}
	}
	const outlines = new Map(drawn.map((group) => [group.id, outline(zoneOf(group.id)!)]));
	for (const arrow of scene.elements) {
		if (arrow.type !== "arrow") continue;
		const segments = segmentsFromPoints(arrow.points);
		const sourceChain = chain(groupOf.get(arrow.sourceNodeId));
		const targetChain = chain(groupOf.get(arrow.targetNodeId));
		const ends = new Set([...sourceChain, ...targetChain]);
		const holding = new Set(sourceChain.filter((id) => targetChain.includes(id)));
		for (const group of drawn) {
			const zone = zoneOf(group.id)!;
			if (
				!ends.has(group.id) &&
				segments.some((segment) => segmentCrossesBoundsInterior(segment, zone))
			)
				issues.push({
					code: "route-through-zone",
					elementId: arrow.id,
					message: `Arrow "${arrow.id}" passes through zone "${zone.id}".`,
				});
			if (
				holding.has(group.id) &&
				arrow.points.some((point) => !inside({ ...point, width: 0, height: 0 }, zone))
			)
				issues.push({
					code: "route-leaves-zone",
					elementId: arrow.id,
					message: `Arrow "${arrow.id}" leaves zone "${zone.id}", which holds both its ends.`,
				});
			if (
				segments.some((segment) =>
					outlines
						.get(group.id)!
						.some(
							(edge) =>
								edge.orientation === segment.orientation &&
								Math.abs(edge.staticCoordinate - segment.staticCoordinate) <
									GROUP_OUTLINE_CLEARANCE &&
								segmentOverlapLength(edge, segment) > GROUP_OUTLINE_CLEARANCE,
						),
				)
			)
				issues.push({
					code: "route-along-outline",
					elementId: arrow.id,
					message: `Arrow "${arrow.id}" runs along the outline of zone "${zone.id}".`,
				});
			const label = labels.get(group.id);
			if (label && segments.some((segment) => segmentCrossesBoundsInterior(segment, label)))
				issues.push({
					code: "label-crossed",
					elementId: arrow.id,
					message: `Arrow "${arrow.id}" crosses the label of zone "${zone.id}".`,
				});
		}
	}
	for (const text of scene.elements) {
		if (text.type !== "text" || text.containerId || text.id.startsWith("zone-label:")) continue;
		const maxWidth = text.maxWidth ?? 160;
		const wrapped = wrapTextToWidth(text.text, maxWidth, text.fontSize);
		const width = wrappedLabelWidth(wrapped, text.fontSize, maxWidth);
		const height = wrapped.split("\n").length * text.fontSize * 1.35;
		const box = { x: text.x - width / 2, y: text.y - height / 2, width, height };
		for (const group of drawn) {
			const label = labels.get(group.id);
			if (
				(label && overlap(box, label)) ||
				outlines.get(group.id)!.some((edge) => segmentCrossesBoundsInterior(edge, box))
			)
				issues.push({
					code: "label-covered",
					elementId: text.id,
					message: `Text "${text.id}" covers the label or outline of zone "${zoneOf(group.id)!.id}".`,
				});
		}
	}
	return issues;
}
