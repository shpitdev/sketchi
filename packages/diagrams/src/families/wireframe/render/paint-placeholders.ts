import { type WireframeComponent } from "../document/wireframe-schemas";
import {
	type CanvasElement as SceneElement,
	type CanvasPoint as ScenePoint,
} from "@sketchi/drawing";
import { FIELD_PAD } from "../layout/device-metrics";
import { type Box, type WireframeLook } from "../layout/laid-component";
import {
	columnLefts,
	type MarkPoint,
	type PlacedText,
	placeChart,
	recordTops,
} from "../layout/mark-placement";
import { type Wrapped } from "../layout/text-metrics";
import {
	FILL,
	freeText,
	INK,
	line,
	LINE,
	MUTED,
	PLACEHOLDER,
	REGION,
	type Scope,
	shape,
	splitAround,
	STROKE,
	TEXT,
	WHITE,
	WIDGET,
	WIREFRAME_ACCENT,
} from "./scene-shapes";

export function paintImage(
	component: WireframeComponent,
	label: Wrapped | undefined,
	placed: PlacedText | undefined,
	box: Box,
	scope: Scope,
	id: string,
): SceneElement[] {
	const elements: SceneElement[] = [
		shape(
			`${id}:box`,
			"image",
			box,
			REGION,
			{ fill: FILL, stroke: LINE },
			component.label ?? "Image",
			scope,
		),
	];
	const corners: [ScenePoint, ScenePoint][] = [
		[
			{ x: box.x, y: box.y },
			{ x: box.x + box.width, y: box.y + box.height },
		],
		[
			{ x: box.x + box.width, y: box.y },
			{ x: box.x, y: box.y + box.height },
		],
	];
	const hole = label
		? {
				left: box.x + (box.width - label.width) / 2 - 6,
				right: box.x + (box.width + label.width) / 2 + 6,
				top: box.y + (box.height - label.height) / 2 - 4,
				bottom: box.y + (box.height + label.height) / 2 + 4,
			}
		: undefined;
	corners.forEach(([from, to], index) => {
		const pieces = hole ? splitAround(from, to, hole) : [[from, to] as const];
		pieces.forEach(([start, end], piece) =>
			elements.push(
				line(`${id}:cross-${index}${piece ? `-${piece}` : ""}`, [start, end], LINE, 1, scope),
			),
		);
	});
	if (placed) elements.push(freeText(`${id}:text`, placed, MUTED, scope));
	return elements;
}

export function paintChart(
	component: WireframeComponent,
	look: Extract<WireframeLook, { kind: "chart" }>,
	title: PlacedText | undefined,
	box: Box,
	scope: Scope,
	id: string,
): SceneElement[] {
	const elements: SceneElement[] = [
		shape(
			`${id}:box`,
			"chart",
			box,
			REGION,
			{ fill: WHITE, stroke: LINE },
			component.label ?? "Chart",
			scope,
		),
	];
	if (title) elements.push(freeText(`${id}:title`, title, TEXT, scope));
	const marks = placeChart(component.kind ?? "bar", look, box);
	if (marks.kind === "pie")
		return [...elements, ...paintPie(marks.circle, marks.slices, scope, id)];
	const { plot, base } = marks;
	elements.push(
		line(
			`${id}:x-axis`,
			[
				{ x: plot.x, y: base },
				{ x: plot.x + plot.width, y: base },
			],
			STROKE,
			1,
			scope,
		),
		line(
			`${id}:y-axis`,
			[
				{ x: plot.x, y: plot.y },
				{ x: plot.x, y: base },
			],
			STROKE,
			1,
			scope,
		),
	);
	if (marks.kind === "line")
		return [...elements, line(`${id}:series`, marks.series, WIREFRAME_ACCENT, 2, scope)];
	return [
		...elements,
		...marks.bars.map((bar, index) =>
			shape(
				`${id}:bar-${index}`,
				"chart-bar",
				bar,
				REGION,
				{ fill: PLACEHOLDER, stroke: PLACEHOLDER },
				"Bar",
				scope,
			),
		),
	];
}

function paintPie(
	circle: Box,
	slices: readonly (readonly [MarkPoint, MarkPoint])[],
	scope: Scope,
	id: string,
): SceneElement[] {
	return [
		shape(
			`${id}:pie`,
			"chart-pie",
			circle,
			WIDGET,
			{ fill: FILL, stroke: STROKE, shape: "ellipse" },
			"Pie",
			scope,
		),
		...slices.map((slice, index) => line(`${id}:slice-${index}`, slice, STROKE, 1, scope)),
	];
}

export function paintColumnTable(
	look: Extract<WireframeLook, { kind: "column-table" }>,
	placed: readonly PlacedText[],
	box: Box,
	scope: Scope,
	id: string,
): SceneElement[] {
	const { headers, columns, headHeight, rows, rowHeight } = look;
	const elements: SceneElement[] = [
		shape(
			`${id}:box`,
			"table",
			box,
			REGION,
			{ fill: WHITE, stroke: LINE },
			headers.join(" | "),
			scope,
		),
		shape(
			`${id}:head`,
			"table-head",
			{ x: box.x, y: box.y, width: box.width, height: headHeight },
			REGION,
			{ fill: FILL, stroke: LINE },
			"Header",
			scope,
		),
	];
	const lefts = columnLefts(columns, box);
	placed.forEach((text, index) =>
		elements.push(freeText(`${id}:header-${index}`, text, INK, scope)),
	);
	for (let row = 0; row < rows; row += 1) {
		const top = box.y + headHeight + row * rowHeight;
		if (row > 0)
			elements.push(
				line(
					`${id}:rule-${row}`,
					[
						{ x: box.x, y: top },
						{ x: box.x + box.width, y: top },
					],
					PLACEHOLDER,
					1,
					scope,
				),
			);
		columns.forEach((column, index) => {
			const share = [0.7, 0.5, 0.62, 0.45, 0.66, 0.55][(row + index * 2) % 6]!;
			const length = Math.max(12, Math.round((column - 2 * FIELD_PAD) * share));
			const left = lefts[index]! + FIELD_PAD;
			elements.push(
				line(
					`${id}:cell-${row}-${index}`,
					[
						{ x: left + 2, y: top + rowHeight / 2 },
						{ x: left + length - 2, y: top + rowHeight / 2 },
					],
					PLACEHOLDER,
					4,
					scope,
				),
			);
		});
	}
	return elements;
}

export function paintRecordTable(
	look: Extract<WireframeLook, { kind: "record-table" }>,
	placed: readonly PlacedText[],
	box: Box,
	scope: Scope,
	id: string,
): SceneElement[] {
	const { headers, texts, headerWidth, fieldHeights } = look;
	const elements: SceneElement[] = [
		shape(
			`${id}:box`,
			"table",
			box,
			REGION,
			{ fill: WHITE, stroke: LINE },
			headers.join(" | "),
			scope,
		),
	];
	recordTops(look, box).forEach(({ top: recordTop, fields }, row) => {
		if (row > 0)
			elements.push(
				line(
					`${id}:rule-${row}`,
					[
						{ x: box.x, y: recordTop - 8 },
						{ x: box.x + box.width, y: recordTop - 8 },
					],
					PLACEHOLDER,
					1,
					scope,
				),
			);
		texts.forEach((text, index) => {
			const top = fields[index]!;
			const fieldHeight = fieldHeights[index]!;
			elements.push(
				freeText(`${id}:header-${row}-${index}`, placed[row * texts.length + index]!, MUTED, scope),
			);
			const valueLeft = box.x + FIELD_PAD + Math.max(headerWidth, text.width) + FIELD_PAD;
			const room = box.x + box.width - FIELD_PAD - valueLeft;
			const share = [0.8, 0.55, 0.7, 0.6][(row + index) % 4]!;
			elements.push(
				line(
					`${id}:cell-${row}-${index}`,
					[
						{ x: valueLeft + 2, y: top + fieldHeight / 2 },
						{ x: valueLeft + Math.max(10, room * share) - 2, y: top + fieldHeight / 2 },
					],
					PLACEHOLDER,
					4,
					scope,
				),
			);
		});
	});
	return elements;
}
