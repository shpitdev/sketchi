import {
	CANVAS_CROSSABLE_RENDERER_ROLES,
	type CanvasConnectorElement,
	type CanvasFrameElement,
	type CanvasPoint,
	type CanvasShapeElement,
	type CanvasSide,
	type CanvasSpec,
	canvasComposedOutlinePoint,
	connectorEndpoints,
	cubicConnectorPoints,
	isCanvasComposedShape,
	segmentCrossesBoundsInterior,
	segmentOverlapLength,
	segmentsFromPoints,
	segmentsOverlapInterior,
} from "@sketchi/drawing";
import { routeEntersShape } from "@sketchi/drawing/excalidraw";

type ConnectorEnd = CanvasFrameElement | CanvasShapeElement;
export type Route = CanvasConnectorElement["points"];
export type Ends = readonly [source: ConnectorEnd, target: ConnectorEnd];

const STUB = 24;
const MINIMUM_RUN = 14;
const CROWDED = 14;
const SIDES = ["top", "right", "bottom", "left"] as const;
const OUTWARD: Readonly<Record<CanvasSide, CanvasPoint>> = {
	top: { x: 0, y: -1 },
	right: { x: 1, y: 0 },
	bottom: { x: 0, y: 1 },
	left: { x: -1, y: 0 },
};

const isUpright = (side: CanvasSide) => side === "top" || side === "bottom";

function outlinePoint(end: ConnectorEnd, side: CanvasSide, ratio: number): CanvasPoint {
	const depth = isUpright(side) ? end.height : end.width;
	const off = Math.abs(2 * ratio - 1);
	const shape = end.type === "node" ? end.shape : "rectangle";
	const inset =
		shape === "ellipse" || shape === "circle"
			? (depth / 2) * (1 - Math.sqrt(Math.max(0, 1 - off * off)))
			: shape === "diamond"
				? (depth / 2) * off
				: 0;
	const x = end.x + end.width * ratio;
	const y = end.y + end.height * ratio;
	const point = {
		top: { x, y: end.y + inset },
		right: { x: end.x + end.width - inset, y },
		bottom: { x, y: end.y + end.height - inset },
		left: { x: end.x + inset, y },
	}[side];
	return end.type === "node" && isCanvasComposedShape(end.shape)
		? canvasComposedOutlinePoint({ ...end, shape: end.shape }, side, point)
		: point;
}

function sideLeft(end: ConnectorEnd, point: CanvasPoint, next: CanvasPoint): CanvasSide {
	if (Math.abs(point.x - next.x) < 0.01) return next.y < point.y ? "top" : "bottom";
	if (Math.abs(point.y - next.y) < 0.01) return next.x < point.x ? "left" : "right";
	const across = (point.x - end.x - end.width / 2) / end.width;
	const down = (point.y - end.y - end.height / 2) / end.height;
	if (Math.abs(across) > Math.abs(down)) return across < 0 ? "left" : "right";
	return down < 0 ? "top" : "bottom";
}

/** Where a route's end lands once its shape has moved or been resized. */
function movedEnd(
	before: ConnectorEnd,
	after: ConnectorEnd,
	point: CanvasPoint,
	next: CanvasPoint,
): CanvasPoint {
	if (before.width === after.width && before.height === after.height)
		return { x: point.x + after.x - before.x, y: point.y + after.y - before.y };
	const side = sideLeft(before, point, next);
	const ratio = isUpright(side)
		? (point.x - before.x) / before.width
		: (point.y - before.y) / before.height;
	return outlinePoint(after, side, Math.min(0.95, Math.max(0.05, ratio)));
}

/** Drops repeated points and bends a straight run passes through; a run that doubles back keeps its. */
function simplified(points: readonly CanvasPoint[]): CanvasPoint[] {
	const kept: CanvasPoint[] = [];
	for (const point of points) {
		const last = kept.at(-1);
		if (last && Math.hypot(last.x - point.x, last.y - point.y) < 0.01) continue;
		const before = kept.at(-2);
		if (
			last &&
			before &&
			((before.x === last.x && last.x === point.x) ||
				(before.y === last.y && last.y === point.y)) &&
			(last.x - before.x) * (point.x - last.x) + (last.y - before.y) * (point.y - last.y) > 0
		)
			kept.pop();
		kept.push(point);
	}
	return kept;
}

const isSquare = (points: readonly CanvasPoint[]) =>
	points
		.slice(1)
		.every((point, index) => point.x === points[index]!.x || point.y === points[index]!.y);

const asRoute = (points: readonly CanvasPoint[]) => points as Route;

function straightBetween(
	[source, target]: Ends,
	from: readonly [CanvasPoint, CanvasPoint],
): CanvasPoint[] | undefined {
	const upright = from[0].x === from[1].x;
	const span = (end: ConnectorEnd) => {
		const [start, size] = upright ? [end.x, end.width] : [end.y, end.height];
		return [start + size * 0.2, start + size * 0.8] as const;
	};
	const [a, b] = [span(source), span(target)];
	const [low, high] = [Math.max(a[0], b[0]), Math.min(a[1], b[1])];
	if (low > high) return undefined;
	const forward = upright ? from[1].y > from[0].y : from[1].x > from[0].x;
	const along = Math.round(Math.min(high, Math.max(low, upright ? from[1].x : from[1].y)));
	const [out, into] = upright ? (["bottom", "top"] as const) : (["right", "left"] as const);
	const at = (end: ConnectorEnd, side: CanvasSide) =>
		outlinePoint(end, side, upright ? (along - end.x) / end.width : (along - end.y) / end.height);
	const points = [at(source, forward ? out : into), at(target, forward ? into : out)];
	return points.map((point) => (upright ? { ...point, x: along } : { ...point, y: along }));
}

function slid(
	route: readonly CanvasPoint[],
	start: CanvasPoint,
	end: CanvasPoint,
	ends: Ends,
): CanvasPoint[] {
	const last = route.length - 1;
	if (!isSquare(route)) return [start, ...route.slice(1, -1), end];
	const upright = route[0]!.x === route[1]!.x;
	if (last === 1) {
		if (upright ? start.x === end.x : start.y === end.y) return [start, end];
		const straight = straightBetween(ends, [
			start,
			upright ? { x: start.x, y: end.y } : { x: end.x, y: start.y },
		]);
		if (straight) return straight;
		const middle = upright ? (start.y + end.y) / 2 : (start.x + end.x) / 2;
		return upright
			? [start, { x: start.x, y: middle }, { x: end.x, y: middle }, end]
			: [start, { x: middle, y: start.y }, { x: middle, y: end.y }, end];
	}
	const points = [...route];
	const leavesUpright = route[last]!.x === route[last - 1]!.x;
	points[0] = start;
	points[last] = end;
	points[1] = upright ? { ...points[1]!, x: start.x } : { ...points[1]!, y: start.y };
	points[last - 1] = leavesUpright
		? { ...points[last - 1]!, x: end.x }
		: { ...points[last - 1]!, y: end.y };
	return points;
}

function bent(route: readonly CanvasPoint[], start: CanvasPoint, end: CanvasPoint): CanvasPoint[] {
	const last = route.length - 1;
	const [first, final] = [route[0]!, route[last]!];
	return route.map((point, index) => {
		const share = index / last;
		const shift = (from: number, to: number, a: number, b: number) =>
			(from - a) * (1 - share) + (to - b) * share;
		return {
			x: Math.round((point.x + shift(start.x, end.x, first.x, final.x)) * 100) / 100,
			y: Math.round((point.y + shift(start.y, end.y, first.y, final.y)) * 100) / 100,
		};
	});
}

const bindable = (end: ConnectorEnd) => ({
	type:
		end.type === "node" && (end.shape === "ellipse" || end.shape === "circle")
			? "ellipse"
			: end.type === "node" && end.shape === "diamond"
				? "diamond"
				: "rectangle",
	x: end.x,
	y: end.y,
	width: end.width,
	height: end.height,
	roundness: null,
});

function folds(points: readonly CanvasPoint[], [source, target]: Ends): boolean {
	const route = points.map(({ x, y }) => [x, y] as const);
	return (
		routeEntersShape(route, bindable(source), "start") ||
		routeEntersShape(route, bindable(target), "end")
	);
}

function doublesBack(points: readonly CanvasPoint[]): boolean {
	return points.slice(2).some((point, index) => {
		const [before, middle] = [points[index]!, points[index + 1]!];
		return (
			(middle.x - before.x) * (point.x - middle.x) + (middle.y - before.y) * (point.y - middle.y) <
			-0.01
		);
	});
}

const runLength = (from: CanvasPoint, to: CanvasPoint) => Math.hypot(from.x - to.x, from.y - to.y);

interface Surroundings {
	readonly boxes: readonly ConnectorEnd[];
	readonly routes: readonly (readonly CanvasPoint[])[];
}

function surroundings(canvas: CanvasSpec, connector: CanvasConnectorElement): Surroundings {
	return {
		boxes: canvas.elements.filter(
			(element): element is CanvasShapeElement =>
				element.type === "node" &&
				element.nodeId !== connector.sourceNodeId &&
				element.nodeId !== connector.targetNodeId &&
				!CANVAS_CROSSABLE_RENDERER_ROLES.some((role) => role === element.rendererRole),
		),
		routes: canvas.elements.flatMap((element) =>
			element.type === "arrow" && element.id !== connector.id ? [element.points] : [],
		),
	};
}

function obstruction(points: readonly CanvasPoint[], { boxes, routes }: Surroundings): number {
	const runs = segmentsFromPoints(points);
	const crossed = boxes.filter((box) => runs.some((run) => segmentCrossesBoundsInterior(run, box)));
	const shared = routes
		.flatMap((route) => segmentsFromPoints(route))
		.filter((other) =>
			runs.some(
				(run) => segmentsOverlapInterior(run, other) && segmentOverlapLength(run, other) > 1,
			),
		);
	return crossed.length * 10 + shared.length;
}

/** How many existing runs a route would hug, close enough to read as one line. */
function crowding(points: readonly CanvasPoint[], { routes }: Surroundings): number {
	const others = routes.flatMap((route) => segmentsFromPoints(route));
	return segmentsFromPoints(points).filter((run) =>
		others.some(
			(other) =>
				run.orientation === other.orientation &&
				Math.abs(run.staticCoordinate - other.staticCoordinate) < CROWDED &&
				Math.min(run.max, other.max) - Math.max(run.min, other.min) > CROWDED,
		),
	).length;
}

function squareRoutes([source, target]: Ends): CanvasPoint[][] {
	const across = [
		Math.min(source.x, target.x) - STUB,
		Math.max(source.x + source.width, target.x + target.width) + STUB,
	];
	const down = [
		Math.min(source.y, target.y) - STUB,
		Math.max(source.y + source.height, target.y + target.height) + STUB,
	];
	const between = SIDES.flatMap((leaving) =>
		SIDES.flatMap((arriving) => {
			const [start, end] = [
				outlinePoint(source, leaving, 0.5),
				outlinePoint(target, arriving, 0.5),
			];
			const outside = (point: CanvasPoint, side: CanvasSide) => ({
				x: point.x + OUTWARD[side].x * STUB,
				y: point.y + OUTWARD[side].y * STUB,
			});
			const [out, into] = [outside(start, leaving), outside(end, arriving)];
			const middles: CanvasPoint[][] = [
				[{ x: out.x, y: into.y }],
				[{ x: into.x, y: out.y }],
				...[(out.x + into.x) / 2, ...across].map((x) => [
					{ x, y: out.y },
					{ x, y: into.y },
				]),
				...[(out.y + into.y) / 2, ...down].map((y) => [
					{ x: out.x, y },
					{ x: into.x, y },
				]),
			];
			return middles.map((middle) => simplified([start, out, ...middle, into, end]));
		}),
	);
	const centers = [source, target].map((end) => ({
		x: end.x + end.width / 2,
		y: end.y + end.height / 2,
	})) as [CanvasPoint, CanvasPoint];
	const straight = [
		straightBetween(
			[source, target],
			[
				{ x: centers[1].x, y: centers[0].y },
				{ x: centers[1].x, y: centers[1].y },
			],
		),
		straightBetween(
			[source, target],
			[
				{ x: centers[0].x, y: centers[1].y },
				{ x: centers[1].x, y: centers[1].y },
			],
		),
	].filter((route) => route !== undefined);
	return [...straight, ...between];
}

function detour(ends: Ends, around: Surroundings): CanvasPoint[] {
	const cost = (points: readonly CanvasPoint[]) => {
		const runs = segmentsFromPoints(points);
		const length = points
			.slice(1)
			.reduce((sum, point, index) => sum + runLength(points[index]!, point), 0);
		const enters = ends.some((end) => runs.some((run) => segmentCrossesBoundsInterior(run, end)));
		return (
			length +
			points.length * 60 +
			obstruction(points, around) * 400 +
			crowding(points, around) * 300 +
			(enters && points.length > 2 ? 100_000 : 0) +
			(doublesBack(points) || points.length < 2 ? 100_000 : 0)
		);
	};
	const priced = squareRoutes(ends).map((points) => ({ points, cost: cost(points) }));
	return priced.reduce((best, next) => (next.cost < best.cost ? next : best)).points;
}

/** A curve leaving and entering square to the sides that face each other. */
function curveBetween(ends: Ends): Route {
	const [source, target] = ends;
	const curves = SIDES.flatMap((leaving) =>
		SIDES.map((arriving) => {
			const [start, end] = [
				outlinePoint(source, leaving, 0.5),
				outlinePoint(target, arriving, 0.5),
			];
			const length = runLength(start, end);
			const reach = Math.max(length / 3, MINIMUM_RUN);
			const beside = (point: CanvasPoint, side: CanvasSide) => ({
				x: point.x + OUTWARD[side].x * reach,
				y: point.y + OUTWARD[side].y * reach,
			});
			const points = cubicConnectorPoints([
				start,
				beside(start, leaving),
				beside(end, arriving),
				end,
			]);
			const turns = isUpright(leaving) === isUpright(arriving) ? 0 : length / 2;
			return { cost: length + turns + (folds(points, ends) ? 100_000 : 0), points };
		}),
	);
	return curves.reduce((best, next) => (next.cost < best.cost ? next : best)).points;
}

export function routeBetween(
	canvas: CanvasSpec,
	connector: CanvasConnectorElement,
	ends: Ends,
): Route {
	return connector.curved
		? curveBetween(ends)
		: asRoute(detour(ends, surroundings(canvas, connector)));
}

function follow(
	canvas: CanvasSpec,
	connector: CanvasConnectorElement,
	before: Ends,
	after: Ends,
): Route {
	const route = connector.curved ? connector.points : simplified(connector.points);
	const last = route.length - 1;
	if (last < 1) return routeBetween(canvas, connector, after);
	const start = movedEnd(before[0], after[0], route[0]!, route[1]!);
	const end = movedEnd(before[1], after[1], route[last]!, route[last - 1]!);
	const shift = { x: start.x - route[0]!.x, y: start.y - route[0]!.y };
	if (
		Math.abs(end.x - route[last]!.x - shift.x) < 0.01 &&
		Math.abs(end.y - route[last]!.y - shift.y) < 0.01
	)
		return asRoute(connector.points.map(({ x, y }) => ({ x: x + shift.x, y: y + shift.y })));
	if (connector.curved) {
		const points = bent(route, start, end);
		return folds(points, after) ? routeBetween(canvas, connector, after) : asRoute(points);
	}
	const points = simplified(slid(route, start, end, after));
	const isSound =
		points.length > 1 &&
		!doublesBack(points) &&
		runLength(points[0]!, points[1]!) >= MINIMUM_RUN &&
		runLength(points.at(-1)!, points.at(-2)!) >= MINIMUM_RUN &&
		!folds(points, after);
	const around = surroundings(canvas, connector);
	const blocked = isSound ? obstruction(points, around) : Number.POSITIVE_INFINITY;
	if (blocked === 0 || before[0].id === before[1].id) return asRoute(points);
	const rerouted = detour(after, around);
	return asRoute(obstruction(rerouted, around) < blocked ? rerouted : points);
}

const isSameRoute = (a: readonly CanvasPoint[], b: readonly CanvasPoint[]) =>
	a.length === b.length && a.every((point, index) => runLength(point, b[index]!) < 1);

/** The route a connector had, fitted to its shapes now and kept apart from a twin's. */
export function reattachedRoute(
	canvas: CanvasSpec,
	connector: CanvasConnectorElement,
	before: Ends,
	after: Ends,
): Route {
	const kept = follow(canvas, connector, before, after);
	const { routes } = surroundings(canvas, connector);
	return routes.some((route) => isSameRoute(route, kept))
		? routeBetween(canvas, connector, after)
		: kept;
}

function moved(before: ConnectorEnd, after: ConnectorEnd): boolean {
	return (
		before.x !== after.x ||
		before.y !== after.y ||
		before.width !== after.width ||
		before.height !== after.height
	);
}

interface Anchor {
	readonly along: number;
	readonly fromEnd: boolean;
	readonly offset: CanvasPoint;
	readonly upright: boolean;
}

function labelAnchor(route: readonly CanvasPoint[], label: CanvasPoint): Anchor {
	let walked = 0;
	let best: { along: number; gap: number; offset: CanvasPoint; upright: boolean } | undefined;
	for (const [index, to] of route.slice(1).entries()) {
		const from = route[index]!;
		const [dx, dy] = [to.x - from.x, to.y - from.y];
		const length = Math.hypot(dx, dy);
		const share = Math.min(
			1,
			Math.max(0, ((label.x - from.x) * dx + (label.y - from.y) * dy) / (length * length || 1)),
		);
		const offset = { x: label.x - from.x - dx * share, y: label.y - from.y - dy * share };
		const gap = Math.hypot(offset.x, offset.y);
		if (!best || gap < best.gap)
			best = {
				along: walked + length * share,
				gap,
				offset,
				upright: Math.abs(dy) >= Math.abs(dx),
			};
		walked += length;
	}
	if (!best) return { along: 0, fromEnd: false, offset: { x: 0, y: 0 }, upright: false };
	const fromEnd = best.along > walked / 2;
	return {
		along: fromEnd ? walked - best.along : best.along,
		fromEnd,
		offset: best.offset,
		upright: best.upright,
	};
}

function pointAlong(route: readonly CanvasPoint[], distance: number) {
	let left = distance;
	for (const [index, to] of route.slice(1).entries()) {
		const from = route[index]!;
		const length = runLength(from, to);
		if (left > length && index < route.length - 2) {
			left -= length;
			continue;
		}
		const share = Math.min(1, left / (length || 1));
		return {
			point: { x: from.x + (to.x - from.x) * share, y: from.y + (to.y - from.y) * share },
			upright: Math.abs(to.y - from.y) >= Math.abs(to.x - from.x),
		};
	}
	return { point: route[0]!, upright: false };
}

export function besideRoute(point: CanvasPoint, upright: boolean, labelWidth: number): CanvasPoint {
	return upright
		? { x: point.x + 8 + labelWidth / 2, y: point.y }
		: { x: point.x, y: point.y - 14 };
}

/** Keeps a label as far along its connector as it was, on the same side of the line. */
export function labelOnRoute(
	before: readonly CanvasPoint[],
	after: readonly CanvasPoint[],
	label: CanvasPoint,
	labelWidth: number,
): CanvasPoint {
	const anchor = labelAnchor(before, label);
	const { point, upright } = pointAlong(anchor.fromEnd ? after.toReversed() : after, anchor.along);
	return upright === anchor.upright
		? { x: point.x + anchor.offset.x, y: point.y + anchor.offset.y }
		: besideRoute(point, upright, labelWidth);
}

export function middleOfRoute(route: readonly CanvasPoint[]) {
	const length = route
		.slice(1)
		.reduce((sum, point, index) => sum + runLength(route[index]!, point), 0);
	return pointAlong(route, length / 2);
}

/** New routes, by connector id, for every connector whose shapes moved between two drawings. */
export function followedRoutes(before: CanvasSpec, after: CanvasSpec): ReadonlyMap<string, Route> {
	const [old, now] = [connectorEndpoints(before.elements), connectorEndpoints(after.elements)];
	const routes = new Map<string, Route>();
	for (const element of after.elements) {
		if (element.type !== "arrow") continue;
		const { sourceNodeId, targetNodeId } = element;
		const [oldSource, oldTarget] = [old.get(sourceNodeId), old.get(targetNodeId)];
		const [source, target] = [now.get(sourceNodeId), now.get(targetNodeId)];
		if (!oldSource || !oldTarget || !source || !target) continue;
		if (!moved(oldSource, source) && !moved(oldTarget, target)) continue;
		routes.set(element.id, follow(after, element, [oldSource, oldTarget], [source, target]));
	}
	return routes;
}
