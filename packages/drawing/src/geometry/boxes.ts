export interface Bounds {
	readonly x: number;
	readonly y: number;
	readonly width: number;
	readonly height: number;
}

export interface EdgeBox {
	readonly x0: number;
	readonly x1: number;
	readonly y0: number;
	readonly y1: number;
}

export function clearanceBelow(
	placed: readonly EdgeBox[],
	boxes: readonly EdgeBox[],
	margin: number,
	slack = 0,
): number {
	let offset = -Infinity;
	for (const box of boxes) {
		for (const other of placed) {
			if (box.x0 < other.x1 + slack && other.x0 < box.x1 + slack) {
				offset = Math.max(offset, other.y1 + margin - box.y0);
			}
		}
	}
	return offset;
}

export function clearanceRight(
	placed: readonly EdgeBox[],
	boxes: readonly EdgeBox[],
	margin: number,
	slack = 0,
): number {
	let offset = -Infinity;
	for (const box of boxes) {
		for (const other of placed) {
			if (box.y0 < other.y1 + slack && other.y0 < box.y1 + slack) {
				offset = Math.max(offset, other.x1 + margin - box.x0);
			}
		}
	}
	return offset;
}

export function clearanceLeft(
	placed: readonly EdgeBox[],
	boxes: readonly EdgeBox[],
	margin: number,
	slack = 0,
): number {
	let offset = Infinity;
	for (const box of boxes) {
		for (const other of placed) {
			if (box.y0 < other.y1 + slack && other.y0 < box.y1 + slack) {
				offset = Math.min(offset, other.x0 - margin - box.x1);
			}
		}
	}
	return offset;
}
