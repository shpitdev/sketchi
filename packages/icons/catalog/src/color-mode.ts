import type { IconColor, IconSurfaceTreatment } from "./manifest";
import type { MarkPixels } from "./mark-features";

const ICON_SURFACES = Object.freeze({ dark: "#1e1e1e", light: "#ffffff" });

const MIN_BODY_ALPHA = 128;
const MAX_NEUTRAL_CHANNEL_SPREAD = 36;
const MAX_COLORED_SHARE = 0.04;
const MAX_BLEND_LAB_DISTANCE = 25;
/**
 * Only the dark surface sets a contrast floor: deep colors lose their hue there (dark navy reads
 * as black), while on white a saturated light color (yellow) still reads.
 */
const DARK_BLEND_CONTRAST = 1.75;
const MAX_BLENDED_SHARE = 0.4;
const MAX_SAME_PAINT_LAB_DISTANCE = 12;
const MIN_BACKDROP_OUTLINE_SHARE = 0.85;
/** A circle fills 0.79 of its box; set this above that and round badges stop being backdrops. */
const MIN_BACKDROP_BOX_FILL = 0.7;
const MIN_BACKDROP_CONTENT_SHARE = 0.03;

type Lab = readonly [number, number, number];

function linear(value: number): number {
	const channel = value / 255;
	return channel <= 0.040_45 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
}

function labPart(value: number): number {
	return value > 0.008_856 ? Math.cbrt(value) : 7.787 * value + 16 / 116;
}

function luminance(red: number, green: number, blue: number): number {
	return 0.2126 * linear(red) + 0.7152 * linear(green) + 0.0722 * linear(blue);
}

function srgbLab(red: number, green: number, blue: number): Lab {
	const r = linear(red);
	const g = linear(green);
	const b = linear(blue);
	const x = labPart((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.950_47);
	const y = labPart(0.2126 * r + 0.7152 * g + 0.0722 * b);
	const z = labPart((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.088_83);
	return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

function labDistance(left: Lab, right: Lab): number {
	return Math.hypot(left[0] - right[0], left[1] - right[1], left[2] - right[2]);
}

function contrast(left: number, right: number): number {
	return (Math.max(left, right) + 0.05) / (Math.min(left, right) + 0.05);
}

interface Surface {
	readonly lab: Lab;
	readonly luminance: number;
	readonly blendBelowContrast: number;
}

function surface(color: string, blendBelowContrast: number): Surface {
	const value = Number.parseInt(color.slice(1, 7), 16);
	const rgb = [(value >> 16) & 255, (value >> 8) & 255, value & 255] as const;
	return { lab: srgbLab(...rgb), luminance: luminance(...rgb), blendBelowContrast };
}

const SURFACES = {
	dark: surface(ICON_SURFACES.dark, DARK_BLEND_CONTRAST),
	light: surface(ICON_SURFACES.light, 1),
};

interface Paint {
	readonly lab: Lab;
	readonly luminance: number;
	readonly neutral: boolean;
}

interface Body {
	readonly width: number;
	readonly height: number;
	readonly bodyIndexByCell: Int32Array;
	readonly cellByBodyIndex: Int32Array;
	readonly paintIdByBodyIndex: Int32Array;
	readonly paints: readonly Paint[];
	readonly onOutline: Uint8Array;
	readonly boxArea: number;
}

function blends(paint: Paint, against: Surface): boolean {
	return (
		labDistance(paint.lab, against.lab) < MAX_BLEND_LAB_DISTANCE ||
		contrast(paint.luminance, against.luminance) < against.blendBelowContrast
	);
}

function eachNeighbor(body: Body, index: number, visit: (neighbor: number) => void): void {
	const cell = body.cellByBodyIndex[index] ?? 0;
	const x = cell % body.width;
	const cells = [
		x > 0 ? cell - 1 : -1,
		x < body.width - 1 ? cell + 1 : -1,
		cell - body.width,
		cell + body.width,
	];
	for (const neighbor of cells) {
		const at =
			neighbor < 0 || neighbor >= body.bodyIndexByCell.length
				? -1
				: (body.bodyIndexByCell[neighbor] ?? -1);
		if (at !== -1) visit(at);
	}
}

function measureBody(pixels: MarkPixels): Body {
	const { data, width, height } = pixels;
	const size = width * height;
	const opaque = (index: number) => (data[index * 4 + 3] ?? 0) >= MIN_BODY_ALPHA;
	const outsideFromEdge = new Uint8Array(size);
	const queue: number[] = [];
	const visit = (index: number) => {
		if (outsideFromEdge[index] === 0 && !opaque(index)) {
			outsideFromEdge[index] = 1;
			queue.push(index);
		}
	};
	for (let x = 0; x < width; x += 1) {
		visit(x);
		visit((height - 1) * width + x);
	}
	for (let y = 0; y < height; y += 1) {
		visit(y * width);
		visit(y * width + width - 1);
	}
	while (queue.length > 0) {
		const index = queue.pop() ?? 0;
		const x = index % width;
		if (x > 0) visit(index - 1);
		if (x < width - 1) visit(index + 1);
		if (index >= width) visit(index - width);
		if (index < size - width) visit(index + width);
	}
	const bodyIndexByCell = new Int32Array(size).fill(-1);
	const cells: number[] = [];
	for (let index = 0; index < size; index += 1) {
		if (opaque(index)) bodyIndexByCell[index] = cells.push(index) - 1;
	}
	const cellByBodyIndex = Int32Array.from(cells);
	const paintIdByBodyIndex = new Int32Array(cells.length);
	const onOutline = new Uint8Array(cells.length);
	const paints: Paint[] = [];
	const paintIds = new Map<number, number>();
	let minX = width;
	let minY = height;
	let maxX = -1;
	let maxY = -1;
	cells.forEach((index, bodyIndex) => {
		const red = data[index * 4] ?? 0;
		const green = data[index * 4 + 1] ?? 0;
		const blue = data[index * 4 + 2] ?? 0;
		const key = (red << 16) | (green << 8) | blue;
		let id = paintIds.get(key);
		if (id === undefined) {
			id =
				paints.push({
					lab: srgbLab(red, green, blue),
					luminance: luminance(red, green, blue),
					neutral:
						Math.max(red, green, blue) - Math.min(red, green, blue) < MAX_NEUTRAL_CHANNEL_SPREAD,
				}) - 1;
			paintIds.set(key, id);
		}
		paintIdByBodyIndex[bodyIndex] = id;
		const x = index % width;
		const y = (index - x) / width;
		onOutline[bodyIndex] =
			x === 0 ||
			y === 0 ||
			x === width - 1 ||
			y === height - 1 ||
			outsideFromEdge[index - 1] === 1 ||
			outsideFromEdge[index + 1] === 1 ||
			outsideFromEdge[index - width] === 1 ||
			outsideFromEdge[index + width] === 1
				? 1
				: 0;
		minX = Math.min(minX, x);
		maxX = Math.max(maxX, x);
		minY = Math.min(minY, y);
		maxY = Math.max(maxY, y);
	});
	return {
		width,
		height,
		bodyIndexByCell,
		cellByBodyIndex,
		paintIdByBodyIndex,
		paints,
		onOutline,
		boxArea: (maxX - minX + 1) * (maxY - minY + 1),
	};
}

function backdropPaints(body: Body): readonly boolean[] | undefined {
	const total = body.cellByBodyIndex.length;
	if (total < MIN_BACKDROP_BOX_FILL * body.boxArea) return undefined;
	const outlineCounts = Array.from({ length: body.paints.length }, () => 0);
	let outlineTotal = 0;
	body.onOutline.forEach((edge, index) => {
		if (edge === 0) return;
		const id = body.paintIdByBodyIndex[index] ?? 0;
		outlineCounts[id] = (outlineCounts[id] ?? 0) + 1;
		outlineTotal += 1;
	});
	const commonest = outlineCounts.indexOf(Math.max(...outlineCounts));
	const main = body.paints[commonest];
	if (!main) return undefined;
	const onBackdrop = body.paints.map(
		(paint) => labDistance(paint.lab, main.lab) < MAX_SAME_PAINT_LAB_DISTANCE,
	);
	const outlineOnBackdrop = outlineCounts.reduce(
		(sum, count, id) => sum + (onBackdrop[id] ? count : 0),
		0,
	);
	if (outlineOnBackdrop < MIN_BACKDROP_OUTLINE_SHARE * outlineTotal) return undefined;
	let content = 0;
	for (const id of body.paintIdByBodyIndex) if (!onBackdrop[id]) content += 1;
	return content >= MIN_BACKDROP_CONTENT_SHARE * total ? onBackdrop : undefined;
}

function lostShare(body: Body, backdrop: readonly boolean[] | undefined, against: Surface): number {
	const blendingPaint = body.paints.map((paint) => blends(paint, against));
	const backdropId = backdrop?.indexOf(true) ?? -1;
	if (backdrop && backdropId !== -1 && !blendingPaint[backdropId]) return 0;
	const surfaceLike = (index: number) => backdrop?.[body.paintIdByBodyIndex[index] ?? 0] === true;
	const blended = (index: number) =>
		!surfaceLike(index) && blendingPaint[body.paintIdByBodyIndex[index] ?? 0] === true;
	const lost = new Uint8Array(body.cellByBodyIndex.length);
	const queue: number[] = [];
	let shown = 0;
	for (let index = 0; index < body.cellByBodyIndex.length; index += 1) {
		if (surfaceLike(index)) continue;
		shown += 1;
		if (!blended(index)) continue;
		let edge = body.onOutline[index] === 1;
		if (!edge && backdrop) {
			eachNeighbor(body, index, (neighbor) => {
				if (surfaceLike(neighbor)) edge = true;
			});
		}
		if (edge) {
			lost[index] = 1;
			queue.push(index);
		}
	}
	let count = queue.length;
	while (queue.length > 0) {
		eachNeighbor(body, queue.pop() ?? 0, (neighbor) => {
			if (lost[neighbor] === 0 && blended(neighbor)) {
				lost[neighbor] = 1;
				count += 1;
				queue.push(neighbor);
			}
		});
	}
	return count / Math.max(shown, 1);
}

export function iconColor(pixels: MarkPixels): IconColor | undefined {
	const body = measureBody(pixels);
	const total = body.cellByBodyIndex.length;
	if (total === 0) return undefined;
	let colored = 0;
	let darker = 0;
	for (const id of body.paintIdByBodyIndex) {
		const paint = body.paints[id];
		if (!paint) continue;
		if (!paint.neutral) colored += 1;
		if (labDistance(paint.lab, SURFACES.dark.lab) < labDistance(paint.lab, SURFACES.light.lab)) {
			darker += 1;
		}
	}
	const mono = colored / total < MAX_COLORED_SHARE;
	const backdrop = backdropPaints(body);
	const lostOnDark = lostShare(body, backdrop, SURFACES.dark);
	const lostOnLight = lostShare(body, backdrop, SURFACES.light);
	const treatment: IconSurfaceTreatment = mono ? "invert" : "plate";
	// A mark lost on both surfaces is treated only where it loses more: a plate
	// or an inversion that rescues one half would hide the other.
	return {
		colorMode: mono ? (darker / total >= 0.5 ? "mono-dark" : "mono-light") : "multicolor",
		...(lostOnDark > MAX_BLENDED_SHARE && lostOnDark >= lostOnLight ? { onDark: treatment } : {}),
		...(lostOnLight > MAX_BLENDED_SHARE && lostOnLight > lostOnDark ? { onLight: treatment } : {}),
	};
}
