import {
	EXCALIDRAW_ELBOW_DISTANCE,
	excalidrawFixedGlobalPoint,
	excalidrawKeepsElbowEnd,
	excalidrawOutlineHit,
	type Point,
} from "./excalidraw-binding";
import { elbowFixedPointAt, routeEntersShape } from "./route-folds";

export interface ReleasableElement {
	readonly angle: number;
	readonly height: number;
	readonly id: string;
	readonly isDeleted: boolean;
	readonly type: string;
	readonly version: number;
	readonly width: number;
	readonly x: number;
	readonly y: number;
}

export interface ReleasableBinding {
	readonly elementId: string;
	readonly fixedPoint?: Point | null;
}

interface ReleasableArrow extends ReleasableElement {
	readonly elbowed?: boolean;
	readonly endBinding: ReleasableBinding | null;
	readonly fixedSegments?: readonly unknown[] | null;
	readonly points: readonly Point[];
	readonly roundness: unknown;
	readonly startBinding: ReleasableBinding | null;
	readonly type: "arrow";
}

/**
 * Excalidraw turns a rotated arrow about the middle of its drawn stroke, which
 * the sketch's wobble moves from the middle of its points by up to about a pixel
 * (1.1px over every maintained scenario's polylines). Turned about the points'
 * middle, a route reads up to twice that off.
 */
const TURNED_SLACK = 3;

const isArrow = <Element extends ReleasableElement>(
	element: Element,
): element is Element & ReleasableArrow => element.type === "arrow" && !element.isDeleted;

function keepsItsRoute(arrow: ReleasableArrow): boolean {
	if (!arrow.startBinding && !arrow.endBinding) return false;
	return arrow.elbowed
		? (arrow.fixedSegments?.length ?? 0) > 0
		: arrow.points.length > 2 && arrow.roundness === null;
}

/** Excalidraw keeps a rotated arrow's points in its own frame and turns them about their middle. */
function scenePoints(arrow: ReleasableArrow): Point[] {
	const points = arrow.points.map(([x, y]): Point => [arrow.x + x, arrow.y + y]);
	if (!arrow.angle) return points;
	const xs = points.map(([x]) => x);
	const ys = points.map(([, y]) => y);
	const [cx, cy] = [
		(Math.min(...xs) + Math.max(...xs)) / 2,
		(Math.min(...ys) + Math.max(...ys)) / 2,
	];
	const [cos, sin] = [Math.cos(arrow.angle), Math.sin(arrow.angle)];
	return points.map(([x, y]): Point => [
		cx + (x - cx) * cos - (y - cy) * sin,
		cy + (x - cx) * sin + (y - cy) * cos,
	]);
}

interface Port {
	readonly elementId: string;
	readonly fixedPoint: Point;
}
type Ports = readonly [Port | null, Port | null];

function portsOf(arrow: ReleasableArrow, shapes: ReadonlyMap<string, ReleasableElement>): Ports {
	const points = scenePoints(arrow);
	const port = (binding: ReleasableBinding | null, point: Point): Port | null => {
		if (!binding) return null;
		const { elementId, fixedPoint } = binding;
		if (arrow.elbowed && fixedPoint)
			return { elementId, fixedPoint: [fixedPoint[0], fixedPoint[1]] };
		const shape = shapes.get(elementId);
		return shape && shape.width > 0 && shape.height > 0
			? { elementId, fixedPoint: elbowFixedPointAt(shape, point) }
			: null;
	};
	return [port(arrow.startBinding, points[0]!), port(arrow.endBinding, points.at(-1)!)];
}

export function createRouteRelease() {
	let drawn: Map<string, Ports> | undefined;
	let versions = new Map<string, number>();
	let angles = new Map<string, number>();
	return <Element extends ReleasableElement>(
		elements: readonly Element[],
		selectedElementIds: Readonly<Record<string, true>> = {},
	): { readonly elements: readonly Element[]; readonly released: Element[] } => {
		const shapes = new Map<string, ReleasableElement>(
			elements.filter((element) => !element.isDeleted).map((element) => [element.id, element]),
		);
		const routes = elements.filter(isArrow).filter(keepsItsRoute);
		// A polyline's end slides along its shape's side as the shape moves, so
		// ports are read when the scene opens and again only while a person edits
		// the route. Only those routes are released: arrows a person draws keep
		// the kind they chose.
		drawn ??= new Map(routes.map((route) => [route.id, portsOf(route, shapes)]));
		const released = new Map<string, Element>();
		for (const arrow of routes) {
			const ports = drawn.get(arrow.id);
			const version = versions.get(arrow.id);
			if (!ports || version === undefined || version === arrow.version) continue;
			const turned =
				arrow.elbowed &&
				[arrow.startBinding, arrow.endBinding].some((bound) => {
					if (!bound) return false;
					const angle = angles.get(bound.elementId);
					return angle !== undefined && angle !== shapes.get(bound.elementId)?.angle;
				});
			// An elbow arrow's pinned runs do not turn with its shapes, so it loops
			// wide of them or through them: release it even while it is selected.
			if (!turned && selectedElementIds[arrow.id]) {
				drawn.set(arrow.id, portsOf(arrow, shapes));
				continue;
			}
			const points = scenePoints(arrow);
			const slack = arrow.angle ? TURNED_SLACK : 0;
			const folds =
				turned ||
				(["start", "end"] as const).some((end) => {
					const binding = end === "start" ? arrow.startBinding : arrow.endBinding;
					const shape = binding && shapes.get(binding.elementId);
					return (
						shape !== undefined && shape !== null && routeEntersShape(points, shape, end, slack)
					);
				});
			if (!folds) continue;
			const current = portsOf(arrow, shapes);
			const binding = (side: 0 | 1): ReleasableBinding | null => {
				const bound = side === 0 ? arrow.startBinding : arrow.endBinding;
				if (!bound) return null;
				// A shape with no size has no port; Excalidraw snaps its middle to the outline.
				const [x, y] = [ports[side], current[side]].find(
					(port) => port?.elementId === bound.elementId,
				)?.fixedPoint ?? [0.5001, 0.5001];
				return { ...bound, fixedPoint: [x, y] };
			};
			const [x, y] = points[0]!;
			const local = points.map(([px, py]): Point => [px - x, py - y]);
			released.set(arrow.id, {
				...arrow,
				angle: 0,
				elbowed: true,
				endBinding: binding(1),
				endIsSpecial: null,
				fixedSegments: [],
				height: Math.max(...local.map(([, py]) => py)) - Math.min(...local.map(([, py]) => py)),
				points: local,
				roundness: null,
				startBinding: binding(0),
				startIsSpecial: null,
				version: arrow.version + 1,
				width: Math.max(...local.map(([px]) => px)) - Math.min(...local.map(([px]) => px)),
				x,
				y,
			});
		}
		const next = released.size
			? elements.map((element) => released.get(element.id) ?? element)
			: elements;
		versions = new Map(
			next
				.filter(isArrow)
				.filter(keepsItsRoute)
				.map((arrow) => [arrow.id, arrow.version]),
		);
		angles = new Map([...shapes].map(([id, shape]) => [id, shape.angle]));
		return { elements: next, released: [...released.values()] };
	};
}

/**
 * Excalidraw's elbow routing snaps endpoints without rewriting their fixed
 * points, so the ports move to its snapping gap here, with the points, and later
 * moves read the same ports. `mutateElement` must come from the Excalidraw
 * module the editor runs.
 */
export function routeReleased<
	Arrow extends {
		readonly points: readonly Point[];
		readonly x: number;
		readonly y: number;
		readonly startBinding: ReleasableBinding | null;
		readonly endBinding: ReleasableBinding | null;
	},
>(
	mutateElement: (
		arrow: Arrow,
		updates: {
			points?: Arrow["points"];
			startBinding?: Arrow["startBinding"];
			endBinding?: Arrow["endBinding"];
		},
	) => unknown,
	arrow: Arrow,
	shapes: ReadonlyMap<string, ReleasableElement>,
): void {
	const binding = <Binding extends ReleasableBinding | null>(bound: Binding) => {
		const shape = bound && shapes.get(bound.elementId);
		if (!bound?.fixedPoint || !shape || shape.width <= 0 || shape.height <= 0) return undefined;
		const point = excalidrawFixedGlobalPoint(shape, bound.fixedPoint);
		if (excalidrawKeepsElbowEnd(shape, point)) return undefined;
		const center: Point = [shape.x + shape.width / 2, shape.y + shape.height / 2];
		const outline = excalidrawOutlineHit(shape, point, center) ?? point;
		const dx = point[0] - center[0],
			dy = point[1] - center[1];
		const length = Math.hypot(dx, dy);
		// Native bindPointToSnapToElementOutline uses a radial 5px gap. Its
		// strict greater-than branch needs the native PRECISION (1e-4) margin
		// when roundoff would otherwise snap an already-routed port again.
		const gap = EXCALIDRAW_ELBOW_DISTANCE + 1e-4;
		const snapped: Point = length
			? [outline[0] + (dx / length) * gap, outline[1] + (dy / length) * gap]
			: point;
		const [x, y] = elbowFixedPointAt(shape, snapped);
		return { ...bound, fixedPoint: [x, y] as [number, number] };
	};
	const startBinding = binding(arrow.startBinding);
	const endBinding = binding(arrow.endBinding);
	mutateElement(arrow, { points: [arrow.points[0], arrow.points.at(-1)] as Arrow["points"] });
	if (!startBinding && !endBinding) return;
	const endpoint = (bound: typeof startBinding, point: Point): Point => {
		const shape = bound && shapes.get(bound.elementId);
		if (!bound || !shape) return point;
		const [x, y] = excalidrawFixedGlobalPoint(shape, bound.fixedPoint);
		return [x - arrow.x, y - arrow.y];
	};
	mutateElement(arrow, {
		points: [
			endpoint(startBinding, arrow.points[0]!),
			endpoint(endBinding, arrow.points.at(-1)!),
		] as Arrow["points"],
		...(startBinding ? { startBinding } : {}),
		...(endBinding ? { endBinding } : {}),
	});
}
