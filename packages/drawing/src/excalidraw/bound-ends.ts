import {
	type BindableShape,
	EXCALIDRAW_BINDING_GAP,
	excalidrawBoundPoint,
	excalidrawElbowHeading,
	excalidrawElbowOutset,
	excalidrawFixedGlobalPoint,
	excalidrawFixedPoint,
	excalidrawFocusThrough,
	excalidrawKeepsElbowEnd,
	excalidrawOutlineDistance,
	excalidrawOutlineHit,
	excalidrawVectorHeading,
	type FocusBinding,
	isExcalidrawBindableType,
	type Point,
} from "./excalidraw-binding";

/**
 * An axis-aligned line off its shape's middle runs exactly along a side of every
 * box Excalidraw's focus lookup tries, and the lookup needs a strict side; a
 * millionth of a pixel gives it one and draws nothing anyone can see.
 */
const AXIS_TILT = 1e-6;

const KEPT_END_TOLERANCE = 1e-9;

const OUTLINE_TOLERANCE = 0.05;

export interface FocusBoundEnds {
	readonly end?: FocusBinding;
	readonly kept: boolean;
	readonly points: Point[];
	readonly start?: FocusBinding;
}

export interface FixedBoundEnds {
	readonly end?: Point;
	readonly points: Point[];
	readonly readsAsDrawn: boolean;
	readonly start?: Point;
}

const bindable = (shape: BindableShape | undefined) =>
	shape && isExcalidrawBindableType(shape.type) && shape.width > 0 && shape.height > 0
		? shape
		: undefined;

function rotate(point: Point, pivot: Point, angle: number): Point {
	const [dx, dy] = [point[0] - pivot[0], point[1] - pivot[1]];
	return [
		pivot[0] + dx * Math.cos(angle) - dy * Math.sin(angle),
		pivot[1] + dx * Math.sin(angle) + dy * Math.cos(angle),
	];
}

const center = (shape: BindableShape): Point => [
	shape.x + shape.width / 2,
	shape.y + shape.height / 2,
];

const distance = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);

function tiltStuckEnds(
	points: readonly Point[],
	shapes: readonly [BindableShape | undefined, BindableShape | undefined],
	stuck: readonly [boolean, boolean],
	tilt: number,
): Point[] {
	const next = [...points];
	const last = next.length - 1;
	if (next.length > 2) {
		if (stuck[0]) next[0] = rotate(next[0]!, next[1]!, tilt / distance(next[0]!, next[1]!));
		if (stuck[1])
			next[last] = rotate(
				next[last]!,
				next[last - 1]!,
				tilt / distance(next[last]!, next[last - 1]!),
			);
		return next;
	}
	const [start, end] = [next[0]!, next[1]!];
	const pivot =
		stuck[0] && stuck[1]
			? ([(start[0] + end[0]) / 2, (start[1] + end[1]) / 2] as Point)
			: stuck[0]
				? shapes[1]
					? center(shapes[1])
					: end
				: shapes[0]
					? center(shapes[0])
					: start;
	const reach = Math.max(distance(start, pivot), distance(end, pivot));
	return [rotate(start, pivot, tilt / reach), rotate(end, pivot, tilt / reach)];
}

type Focus = readonly [number | undefined, number | undefined];

function runsAlongSide(shape: BindableShape, from: Point, end: Point): boolean {
	if (shape.type === "ellipse" || shape.type === "diamond") return false;
	const near = (a: number, b: number) => Math.abs(a - b) < 1e-6;
	if (from[0] === end[0]) return near(end[0], shape.x) || near(end[0], shape.x + shape.width);
	if (from[1] === end[1]) return near(end[1], shape.y) || near(end[1], shape.y + shape.height);
	return false;
}

export function focusBoundEnds(
	route: readonly Point[],
	startShape: BindableShape | undefined,
	endShape: BindableShape | undefined,
): FocusBoundEnds {
	const shapes = [bindable(startShape), bindable(endShape)] as const;
	if (route.length < 2 || (!shapes[0] && !shapes[1])) return { kept: true, points: [...route] };
	const last = route.length - 1;
	const ends = [
		{ index: 0, neighbour: 1 },
		{ index: last, neighbour: last - 1 },
	] as const;
	const place = (points: readonly Point[], focus: Focus): Point[] => {
		const next = [...points];
		for (const side of [0, 1] as const) {
			const shape = shapes[side];
			const { index, neighbour } = ends[side];
			if (!shape || focus[side] === undefined) continue;
			next[index] =
				excalidrawBoundPoint(
					shape,
					{ focus: focus[side], gap: EXCALIDRAW_BINDING_GAP },
					points[neighbour]!,
					points[index]!,
				) ?? points[index]!;
		}
		return next;
	};
	const focusOf = (points: readonly Point[]): Focus =>
		[0, 1].map((side) => {
			const shape = shapes[side as 0 | 1];
			const { index, neighbour } = ends[side as 0 | 1];
			return shape ? excalidrawFocusThrough(shape, points[neighbour]!, points[index]!) : undefined;
		}) as unknown as Focus;
	const missing = (focus: Focus) =>
		[0, 1].map(
			(side) => shapes[side as 0 | 1] !== undefined && focus[side as 0 | 1] === undefined,
		) as [boolean, boolean];
	// Excalidraw places both ends from the points before it, so only a scene its
	// update maps to itself survives the first touch; iterate until the ends stop
	// moving (Newton steps on a rounded corner included).
	const settle = (points: Point[], fixedFocus?: Focus) => {
		const focus = fixedFocus ?? focusOf(points);
		if (missing(focus).some(Boolean)) return { focus, points };
		for (let pass = 0; pass < 64; pass += 1) {
			const next = place(points, focus);
			const moved = Math.max(...ends.map(({ index }) => distance(next[index]!, points[index]!)));
			points = next;
			if (moved === 0) break;
		}
		return { focus, points };
	};
	// Excalidraw also keeps an end it cannot aim at the outline (on its focus
	// point inside the shape, or wherever its aim misses), so check the outline too.
	const kept = ({ focus, points }: { focus: Focus; points: readonly Point[] }) =>
		!missing(focus).some(Boolean) &&
		ends.every(({ index }, side) => {
			const shape = shapes[side as 0 | 1];
			if (!shape) return true;
			const placed = place(points, focus)[index]!;
			const point = points[index]!;
			const offset = excalidrawOutlineDistance(shape, point);
			return (
				distance(placed, point) <=
					KEPT_END_TOLERANCE * Math.max(1, Math.abs(point[0]), Math.abs(point[1])) &&
				offset !== null &&
				offset >= -OUTLINE_TOLERANCE &&
				offset <= EXCALIDRAW_BINDING_GAP + OUTLINE_TOLERANCE
			);
		});
	const withBindings = (
		{ focus, points }: { focus: Focus; points: Point[] },
		keeps = true,
	): FocusBoundEnds => ({
		kept: keeps,
		points,
		...(shapes[0] ? { start: { focus: focus[0] ?? 0, gap: EXCALIDRAW_BINDING_GAP } } : {}),
		...(shapes[1] ? { end: { focus: focus[1] ?? 0, gap: EXCALIDRAW_BINDING_GAP } } : {}),
	});

	// A run along its shape's side stays inside the gap, so Excalidraw places its
	// end on the far corner.
	const hugsSide = ends.some(
		({ index, neighbour }, side) =>
			shapes[side as 0 | 1] !== undefined &&
			runsAlongSide(shapes[side as 0 | 1]!, route[neighbour]!, route[index]!),
	);
	if (hugsSide) return withBindings({ focus: [0, 0], points: [...route] }, false);
	const drawn = settle([...route]);
	if (kept(drawn)) return withBindings(drawn);
	const stuck = missing(focusOf(route));
	for (const tilt of [AXIS_TILT, -AXIS_TILT]) {
		const attempt = settle(tiltStuckEnds(route, shapes, stuck, tilt));
		if (kept(attempt)) return withBindings(attempt);
	}
	// No focus Excalidraw keeps: aim at the middle, where its update takes the end.
	return withBindings(
		settle([...route], [shapes[0] ? 0 : undefined, shapes[1] ? 0 : undefined]),
		false,
	);
}

/**
 * Excalidraw reads the heading of an end exactly on the outline from the
 * shape's middle, so an end near a corner reads as leaving sideways; a
 * ten-thousandth of a pixel out it reads the side it leaves and still keeps it.
 * Beside a thin shape's long side the ray from the middle runs nearly along the
 * side, so only a millionth stays within Excalidraw's hundredth.
 */
const ELBOW_OUTSETS = [1e-4, 1e-6] as const;

export function fixedBoundEnds(
	route: readonly Point[],
	startShape: BindableShape | undefined,
	endShape: BindableShape | undefined,
): FixedBoundEnds {
	const points = [...route];
	if (points.length < 2) return { points, readsAsDrawn: true };
	const last = points.length - 1;
	let readsAsDrawn = true;
	const place = (
		index: number,
		step: 1 | -1,
		shape: BindableShape | undefined,
	): Point | undefined => {
		if (!shape) return undefined;
		const ratio = (point: Point): Point => [
			(point[0] - shape.x) / shape.width,
			(point[1] - shape.y) / shape.height,
		];
		const target = bindable(shape);
		const end = points[index]!;
		if (!target) return ratio(end);
		const neighbour = points[index + step]!;
		const square = end[0] === neighbour[0] ? 0 : end[1] === neighbour[1] ? 1 : undefined;
		const keepSquare = (point: Point): Point =>
			square === 0 ? [end[0], point[1]] : square === 1 ? [point[0], end[1]] : point;
		const read = (point: Point) =>
			excalidrawFixedGlobalPoint(target, excalidrawFixedPoint(ratio(point)));
		const onOutline = (): Point => {
			if (excalidrawKeepsElbowEnd(target, read(end))) return end;
			// Excalidraw reads a side's middle as 0.5001 of the side; move the drawn
			// end only along the run, so the route stays square.
			const at = read(end);
			const across = (point: Point): Point =>
				square === 0 ? [at[0], point[1]] : square === 1 ? [point[0], at[1]] : point;
			const hit = excalidrawOutlineHit(target, across(neighbour), across(end));
			// Excalidraw snaps a run that misses the outline toward the shape's middle.
			return hit ? keepSquare(hit) : (excalidrawOutlineHit(target, center(target), end) ?? end);
		};
		const outline = onOutline();
		const outward: Point = [neighbour[0] - outline[0], neighbour[1] - outline[1]];
		const length = Math.hypot(outward[0], outward[1]);
		const leaving = excalidrawVectorHeading(outward);
		const readsLeaving = (point: Point) => {
			const heading = excalidrawElbowHeading(target, read(point));
			return heading[0] === leaving[0] && heading[1] === leaving[1];
		};
		const keeps = (point: Point) => excalidrawKeepsElbowEnd(target, read(point));
		const out = (distance: number): Point =>
			length === 0
				? outline
				: keepSquare([
						outline[0] + (outward[0] / length) * distance,
						outline[1] + (outward[1] / length) * distance,
					]);
		const near = ELBOW_OUTSETS.map(out);
		// Excalidraw reads a diamond's side corner, drawn a pixel past the box's
		// middle, as leaving along the side unless the end sits FIXED_BINDING_DISTANCE
		// out. That leaves a gap a polyline's end does not, so it counts as misread.
		const reading = near.find((point) => keeps(point) && readsLeaving(point));
		if (!reading) readsAsDrawn = false;
		const far = () => {
			if (length === 0) return undefined;
			const found = excalidrawElbowOutset(target, outline, outward);
			const point = found && keepSquare(found);
			return point && keeps(point) && readsLeaving(point) ? point : undefined;
		};
		const placed = reading ?? far() ?? near.find(keeps) ?? outline;
		points[index] = placed;
		return excalidrawFixedPoint(ratio(placed));
	};
	const start = place(0, 1, startShape);
	const end = place(last, -1, endShape);
	return {
		points,
		readsAsDrawn,
		...(start ? { start } : {}),
		...(end ? { end } : {}),
	};
}
