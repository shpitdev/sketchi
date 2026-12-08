export interface SankeyBox {
	readonly left: number;
	readonly top: number;
	readonly right: number;
	readonly bottom: number;
}

export type Point = { readonly x: number; readonly y: number };

export function polygonBounds(points: readonly Point[]): SankeyBox {
	let left = Infinity;
	let top = Infinity;
	let right = -Infinity;
	let bottom = -Infinity;
	for (const point of points) {
		left = Math.min(left, point.x);
		right = Math.max(right, point.x);
		top = Math.min(top, point.y);
		bottom = Math.max(bottom, point.y);
	}
	return { left, top, right, bottom };
}

/** The point at t along a band edge's curve: horizontal at both ends, as Sankey links are drawn. */
export function curvePoint(x0: number, y0: number, x1: number, y1: number, t: number): Point {
	const xm = (x0 + x1) / 2;
	const u = 1 - t;
	return {
		x: u * u * u * x0 + 3 * u * u * t * xm + 3 * u * t * t * xm + t * t * t * x1,
		y: y0 + (y1 - y0) * (3 * t * t - 2 * t * t * t),
	};
}

/** The y of a band edge's curve at `x`, clamped to its straight leads outside it. */
export function curveYAt(x0: number, y0: number, x1: number, y1: number, x: number): number {
	if (x <= x0) return y0;
	if (x >= x1) return y1;
	let low = 0;
	let high = 1;
	for (let step = 0; step < 24; step += 1) {
		const middle = (low + high) / 2;
		if (curvePoint(x0, y0, x1, y1, middle).x < x) low = middle;
		else high = middle;
	}
	return curvePoint(x0, y0, x1, y1, (low + high) / 2).y;
}
