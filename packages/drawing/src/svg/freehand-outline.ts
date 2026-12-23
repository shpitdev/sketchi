import type { Point } from "./drawn-element";

/*
 * Ported from perfect-freehand 1.2.0 (MIT, Copyright (c) 2021 Stephen Ruiz Ltd) with the options
 * Excalidraw draws with: untapered, round caps, half smoothing and half streamlining.
 */

const THINNING = 0.6;
const SMOOTHING = 0.5;
const FOLLOW = 0.575;
const PRESSURE_CHANGE = 0.275;
const HALF_TURN = Math.PI + 1e-4;
const TURN_STEPS = 13;
const END_CAP_STEPS = 29;
const END_MARGIN = 3;

export interface FreehandInput {
	readonly points: readonly Point[];
	/** One per point; without them the pen's speed sets the width. */
	readonly pressures: readonly number[] | undefined;
	readonly size: number;
}

interface PenSample {
	readonly distance: number;
	readonly point: Point;
	readonly pressure: number;
	readonly travelled: number;
	readonly vector: Point;
}

const plus = ([ax, ay]: Point, [bx, by]: Point, times = 1): Point => [
	ax + bx * times,
	ay + by * times,
];
const minus = ([ax, ay]: Point, [bx, by]: Point): Point => [ax - bx, ay - by];
const scaled = ([x, y]: Point, by: number): Point => [x * by, y * by];
const across = ([x, y]: Point): Point => [y, -x];
const dot = ([ax, ay]: Point, [bx, by]: Point) => ax * bx + ay * by;
const between = (from: Point, to: Point, share: number) => plus(from, minus(to, from), share);
const lengthOf = ([x, y]: Point) => Math.hypot(x, y);

function around(point: Point, center: Point, angle: number): Point {
	const [x, y] = minus(point, center);
	const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
	return plus([x * cos - y * sin, x * sin + y * cos], center);
}

/** Adds the step up each time, as the original does, so rounding ends an arc on the same point. */
function sweep(point: Point, center: Point, angle: number, steps: number, start: number): Point[] {
	const points: Point[] = [];
	for (let turn = start; turn <= 1; turn += 1 / steps)
		points.push(around(point, center, angle * turn));
	return points;
}

interface TimedPoint {
	readonly at: Point;
	readonly pressure: number | undefined;
}

function spreadOut(inputs: readonly TimedPoint[]): readonly TimedPoint[] {
	const [first, second] = inputs;
	if (!first) return [];
	if (!second) return [first, { at: plus(first.at, [1, 1]), pressure: first.pressure }];
	if (inputs.length > 2) return inputs;
	return [
		first,
		...[1, 2, 3, 4].map((quarter) => ({
			at: between(first.at, second.at, quarter / 4),
			pressure: undefined,
		})),
	];
}

function penSamples({ points, pressures, size }: FreehandInput): PenSample[] {
	const inputs = spreadOut(points.map((at, index) => ({ at, pressure: pressures?.[index] })));
	const first = inputs[0];
	if (!first) return [];
	let latest: PenSample = {
		distance: 0,
		point: first.at,
		pressure: first.pressure ?? 0.25,
		travelled: 0,
		vector: [1, 1],
	};
	const samples = [latest];
	let travelled = 0;
	let started = false;
	for (const [index, input] of inputs.entries()) {
		if (index === 0) continue;
		const point = between(latest.point, input.at, FOLLOW);
		const step = minus(latest.point, point);
		const distance = lengthOf(step);
		if (distance === 0) continue;
		travelled += distance;
		if (index < inputs.length - 1 && !started) {
			if (travelled < size) continue;
			started = true;
		}
		latest = {
			distance,
			point,
			pressure: input.pressure ?? 0.5,
			travelled,
			vector: scaled(step, 1 / distance),
		};
		samples.push(latest);
	}
	samples[0] = { ...samples[0]!, vector: samples[1]?.vector ?? [0, 0] };
	return samples;
}

export function freehandOutline(input: FreehandInput): Point[] {
	const { pressures, size } = input;
	const samples = penSamples(input);
	const [first, last] = [samples[0], samples.at(-1)];
	if (!first || !last || size <= 0) return [];
	const radiusAt = (pressure: number) =>
		size * Math.sin(((0.5 - THINNING * (0.5 - pressure)) * Math.PI) / 2);
	const pressureAfter = (before: number, distance: number) => {
		const speed = Math.min(1, distance / size);
		return Math.min(1, before + (Math.min(1, 1 - speed) - before) * speed * PRESSURE_CHANGE);
	};
	let pressure = samples.slice(0, 10).reduce((before, sample) => {
		const now = pressures ? sample.pressure : pressureAfter(before, sample.distance);
		return (before + now) / 2;
	}, first.pressure);
	let radius = radiusAt(last.pressure);
	let firstRadius: number | undefined;
	let vectorBefore = first.vector;
	let turnedBefore = false;
	const spacing = size * SMOOTHING;
	const [left, right]: [Point[], Point[]] = [[], []];
	let [lastLeft, lastRight] = [first.point, first.point];
	for (const [index, sample] of samples.entries()) {
		const { distance, point, travelled, vector } = sample;
		const next = samples[index + 1];
		if (next && last.travelled - travelled < END_MARGIN) continue;
		const pressureNow = pressures ? sample.pressure : pressureAfter(pressure, distance);
		radius = Math.max(0.01, radiusAt(pressureNow));
		firstRadius ??= radius;
		const ahead = next ? dot(vector, next.vector) : 1;
		const turnsAhead = ahead < 0;
		if (turnsAhead || (dot(vector, vectorBefore) < 0 && !turnedBefore)) {
			const side = scaled(across(vectorBefore), radius);
			left.push(...sweep(minus(point, side), point, HALF_TURN, TURN_STEPS, 0));
			right.push(...sweep(plus(point, side), point, -HALF_TURN, TURN_STEPS, 0));
			[lastLeft, lastRight] = [left.at(-1)!, right.at(-1)!];
			if (turnsAhead) turnedBefore = true;
			continue;
		}
		turnedBefore = false;
		if (!next) {
			const side = scaled(across(vector), radius);
			left.push(minus(point, side));
			right.push(plus(point, side));
			continue;
		}
		const side = scaled(across(between(next.vector, vector, ahead)), radius);
		const [toLeft, toRight] = [minus(point, side), plus(point, side)];
		if (index <= 1 || lengthOf(minus(lastLeft, toLeft)) > spacing) {
			left.push(toLeft);
			lastLeft = toLeft;
		}
		if (index <= 1 || lengthOf(minus(lastRight, toRight)) > spacing) {
			right.push(toRight);
			lastRight = toRight;
		}
		pressure = pressureNow;
		vectorBefore = vector;
	}
	if (samples.length === 1) {
		const side = scaled(across([-1, -1]), Math.SQRT1_2);
		const start = plus(first.point, side, -(firstRadius ?? radius));
		return sweep(start, first.point, HALF_TURN * 2, TURN_STEPS, 1 / TURN_STEPS);
	}
	const startCap = sweep(right[0]!, first.point, HALF_TURN, TURN_STEPS, 1 / TURN_STEPS);
	const endSide = across(scaled(last.vector, -1));
	const endCap = sweep(
		plus(last.point, endSide, radius),
		last.point,
		HALF_TURN * 3,
		END_CAP_STEPS,
		1 / END_CAP_STEPS,
	);
	return [...left, ...endCap, ...right.toReversed(), ...startCap];
}
