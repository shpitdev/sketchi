import { canvasFrameNameBox } from "@sketchi/drawing";
import type { OrgChartDiagram } from "../document";
import {
	buildTrees,
	measureCards,
	ORG_LINE_HEIGHT,
	type PlacedCard,
	type PlacedText,
	placeCard,
	regionRoots,
	textLineCount,
} from "./cards";
import {
	type DottedRoute,
	type DottedRoutes,
	type PlacedFrame,
	type PlacedLink,
	routeDottedLines,
} from "./dotted-routes";
import { layoutOrgTrees, type OrgPoint, type OrgRect } from "./tree";

const PADDING = 40;

export interface PlacedOrgChart {
	readonly frames: readonly PlacedFrame[];
	readonly links: readonly PlacedLink[];
	readonly dotted: readonly DottedRoute[];
	readonly cards: readonly PlacedCard[];
	readonly width: number;
	readonly height: number;
}

type UnframedChart = Omit<PlacedOrgChart, "width" | "height">;

export function layoutOrgChartDiagram(diagram: OrgChartDiagram): PlacedOrgChart {
	const regions = regionRoots(diagram);
	const cards = measureCards(diagram, regions);
	const tree = layoutOrgTrees(buildTrees(diagram, cards, regions));
	const at = (rect: OrgRect): OrgRect => ({ ...rect, x: rect.x + PADDING, y: rect.y + PADDING });
	const rects = new Map([...tree.cards].map(([id, rect]) => [id, at(rect)]));
	const frames: PlacedFrame[] = tree.regions.map((region) => ({
		id: `frame:${region.root}`,
		name: region.label,
		...at(region.frame),
	}));
	const frameOf = new Map(
		tree.regions.flatMap((region) =>
			region.members.map((member) => [member, `frame:${region.root}`] as const),
		),
	);
	const links: PlacedLink[] = tree.links.map((link) => ({
		manager: link.manager,
		report: link.report,
		points: link.points.map((point) => ({ x: point.x + PADDING, y: point.y + PADDING })),
		// A line wholly inside a region moves with it.
		frameId:
			frameOf.get(link.manager) !== undefined &&
			frameOf.get(link.manager) === frameOf.get(link.report)
				? frameOf.get(link.report)
				: undefined,
	}));
	const dotted = chooseDottedRoutes(diagram.dottedLines, { rects, frames, frameOf, links });
	return framedChart({
		frames,
		links,
		dotted: dotted.routes,
		cards: diagram.people.map((person) =>
			placeCard(cards.get(person.id)!, rects.get(person.id)!, frameOf.get(person.id)),
		),
	});
}

function chooseDottedRoutes(
	lines: OrgChartDiagram["dottedLines"],
	chart: Parameters<typeof routeDottedLines>[1],
): DottedRoutes {
	// A line going around the hierarchy never costs a later one its route.
	const around = routeDottedLines(lines, chart, true);
	if (around.unrouted === 0) return around;
	const through = routeDottedLines(lines, chart, false);
	return through.unrouted < around.unrouted ? through : around;
}

function framedChart(chart: UnframedChart): PlacedOrgChart {
	const bounds = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
	const include = (x: number, y: number) => {
		bounds.minX = Math.min(bounds.minX, x);
		bounds.minY = Math.min(bounds.minY, y);
		bounds.maxX = Math.max(bounds.maxX, x);
		bounds.maxY = Math.max(bounds.maxY, y);
	};
	const includeBox = (box: OrgRect) => {
		include(box.x, box.y);
		include(box.x + box.width, box.y + box.height);
	};
	const includeText = (text: PlacedText) => {
		const half = text.maxWidth / 2;
		const tall = (textLineCount(text.text) * text.fontSize * ORG_LINE_HEIGHT) / 2;
		include(text.x - half, text.y - tall);
		include(text.x + half, text.y + tall);
	};
	for (const frame of chart.frames) includeBox(frame);
	for (const link of chart.links) for (const point of link.points) include(point.x, point.y);
	for (const route of chart.dotted) for (const point of route.points) include(point.x, point.y);
	for (const card of chart.cards) {
		includeBox(card.box);
		if (card.avatar) includeBox(card.avatar.box);
		if (card.nameAbove) includeText(card.nameAbove);
	}
	for (const route of chart.dotted) if (route.label) includeText(route.label);
	for (const frame of chart.frames)
		bounds.minY = Math.min(bounds.minY, canvasFrameNameBox(frame).y);
	// Dotted lines may route above or left of the cards; keep the padding on every side.
	const dx = Math.max(0, Math.ceil(PADDING - bounds.minX));
	const dy = Math.max(0, Math.ceil(PADDING - bounds.minY));
	return {
		...shiftedChart(chart, dx, dy),
		width: Math.ceil(bounds.maxX + dx + PADDING),
		height: Math.ceil(bounds.maxY + dy + PADDING),
	};
}

function shiftedChart(chart: UnframedChart, dx: number, dy: number): UnframedChart {
	const point = (at: OrgPoint): OrgPoint => ({ x: at.x + dx, y: at.y + dy });
	const box = <Box extends OrgPoint>(at: Box): Box => ({ ...at, x: at.x + dx, y: at.y + dy });
	return {
		frames: chart.frames.map(box),
		links: chart.links.map((link) => ({ ...link, points: link.points.map(point) })),
		dotted: chart.dotted.map((route) => ({
			...route,
			points: route.points.map(point),
			label: route.label && box(route.label),
		})),
		cards: chart.cards.map((card) => ({
			...card,
			box: box(card.box),
			avatar: card.avatar && { ...card.avatar, box: box(card.avatar.box) },
			bound: box(card.bound),
			nameAbove: card.nameAbove && box(card.nameAbove),
		})),
	};
}
