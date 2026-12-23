import type { Point } from "./drawn-element";
import type { StrokeOp } from "./rough-strokes";

/*
 * Ported from rough.js 4.6.4's fillers and hachure-fill 0.5.2 (MIT, Copyright (c) 2019 and 2023
 * Preet Shihn), for the patterns Excalidraw offers.
 */

export type HatchPattern = "cross-hatch" | "hachure" | "zigzag";

type HatchLine = readonly [Point, Point];

export interface HatchPen {
	readonly gap: number;
	readonly random: () => number;
	readonly roughness: number;
	readonly strokeLine: (from: Point, to: Point) => StrokeOp[];
}

const HATCH_ANGLE = -41;

const radians = (degrees: number) => (degrees * Math.PI) / 180;

function turned([x, y]: Point, degrees: number): Point {
	const [cos, sin] = [Math.cos(radians(degrees)), Math.sin(radians(degrees))];
	return [x * cos - y * sin, x * sin + y * cos];
}

interface ScanEdge {
	readonly bottom: number;
	readonly slope: number;
	readonly top: number;
	x: number;
}

function scanEdges(outline: readonly Point[]): ScanEdge[] {
	return outline
		.flatMap((from, index): ScanEdge[] => {
			const to = outline[(index + 1) % outline.length]!;
			if (from[1] === to[1]) return [];
			const [upper, lower] = from[1] < to[1] ? [from, to] : [to, from];
			return [
				{
					bottom: lower[1],
					slope: (to[0] - from[0]) / (to[1] - from[1]),
					top: upper[1],
					x: upper[0],
				},
			];
		})
		.sort((left, right) => left.top - right.top || left.x - right.x || left.bottom - right.bottom);
}

function levelLines(outline: readonly Point[], gap: number, step: number): HatchLine[] {
	const waiting = scanEdges(outline);
	const lines: HatchLine[] = [];
	let crossed: ScanEdge[] = [];
	let y = waiting[0]?.top ?? 0;
	for (let row = 0; crossed.length > 0 || waiting.length > 0; row += 1) {
		while (waiting[0] && waiting[0].top <= y) crossed.push(waiting.shift()!);
		crossed = crossed.filter(({ bottom }) => bottom > y).sort((left, right) => left.x - right.x);
		if (step !== 1 || row % gap === 0)
			for (let index = 0; index + 1 < crossed.length; index += 2)
				lines.push([
					[Math.round(crossed[index]!.x), y],
					[Math.round(crossed[index + 1]!.x), y],
				]);
		y += step;
		for (const edge of crossed) edge.x += step * edge.slope;
	}
	return lines;
}

function hatchLines(outline: readonly Point[], angle: number, pen: HatchPen): HatchLine[] {
	const gap = Math.max(pen.gap, 0.1);
	const step = pen.roughness >= 1 && pen.random() > 0.7 ? gap : 1;
	const level = outline.map((point) => turned(point, angle + 90));
	return levelLines(level, gap, step).map(([from, to]) => [
		turned(from, -angle - 90),
		turned(to, -angle - 90),
	]);
}

export function hatchStrokes(
	outline: readonly Point[],
	pattern: HatchPattern,
	pen: HatchPen,
): StrokeOp[] {
	const strokes = (lines: readonly HatchLine[]) =>
		lines.flatMap(([from, to]) => pen.strokeLine(from, to));
	const lines = hatchLines(outline, HATCH_ANGLE, pen);
	if (pattern === "hachure") return strokes(lines);
	if (pattern === "cross-hatch")
		return [...strokes(lines), ...strokes(hatchLines(outline, HATCH_ANGLE + 90, pen))];
	const [acrossX, acrossY] = [
		(pen.gap / 2) * Math.cos(radians(HATCH_ANGLE)),
		(pen.gap / 2) * Math.sin(radians(HATCH_ANGLE)),
	];
	return strokes(
		lines
			.filter(([from, to]) => from[0] !== to[0] || from[1] !== to[1])
			.flatMap(([from, to]): HatchLine[] => [
				[[from[0] - acrossX, from[1] + acrossY], to],
				[[from[0] + acrossX, from[1] - acrossY], to],
			]),
	);
}
