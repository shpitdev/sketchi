import { type WireframeComponent } from "../document/wireframe-schemas";
import {
	type CanvasElement as SceneElement,
	type CanvasPoint as ScenePoint,
} from "@sketchi/drawing";
import { FIELD_PAD, LABEL } from "../layout/device-metrics";
import { type Box, type WireframeLook } from "../layout/laid-component";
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

const BAR_SHARES = [0.45, 0.7, 0.55, 0.85, 0.65, 0.95];

const LINE_SHARES = [0.3, 0.55, 0.45, 0.7, 0.6, 0.85, 0.75];

export function paintImage(
	component: WireframeComponent,
	label: Wrapped | undefined,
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
	if (label)
		elements.push(
			freeText(
				`${id}:text`,
				label,
				LABEL,
				{ x: box.x, y: box.y + (box.height - label.height) / 2, width: box.width },
				"center",
				MUTED,
				scope,
			),
		);
	return elements;
}

export function paintChart(
	component: WireframeComponent,
	look: Extract<WireframeLook, { kind: "chart" }>,
	box: Box,
	scope: Scope,
	id: string,
): SceneElement[] {
	const { label, head, plotHeight } = look;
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
	if (label)
		elements.push(
			freeText(
				`${id}:title`,
				label,
				LABEL,
				{ x: box.x + 16, y: box.y + 16, width: label.width },
				"left",
				TEXT,
				scope,
			),
		);
	const plot: Box = {
		x: box.x + 24,
		y: box.y + 16 + head,
		width: box.width - 48,
		height: plotHeight,
	};
	const kind = component.kind ?? "bar";
	if (kind === "pie") return [...elements, ...paintPie(plot, scope, id)];
	const base = plot.y + plot.height;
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
	if (kind === "line") return [...elements, paintLineSeries(plot, base, scope, id)];
	return [...elements, ...paintBars(plot, base, scope, id)];
}

function paintPie(plot: Box, scope: Scope, id: string): SceneElement[] {
	const size = Math.min(plot.width, plot.height);
	const circle: Box = {
		x: plot.x + (plot.width - size) / 2,
		y: plot.y,
		width: size,
		height: size,
	};
	const cx = circle.x + size / 2;
	const cy = circle.y + size / 2;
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
		...[-90, 40, 150].map((degrees, index) => {
			const angle = (degrees * Math.PI) / 180;
			return line(
				`${id}:slice-${index}`,
				[
					{ x: cx, y: cy },
					{ x: cx + (size / 2) * Math.cos(angle), y: cy + (size / 2) * Math.sin(angle) },
				],
				STROKE,
				1,
				scope,
			);
		}),
	];
}

function paintLineSeries(plot: Box, base: number, scope: Scope, id: string): SceneElement {
	const step = (plot.width - 16) / (LINE_SHARES.length - 1);
	return line(
		`${id}:series`,
		LINE_SHARES.map((share, index) => ({
			x: plot.x + 8 + step * index,
			y: base - 8 - (plot.height - 16) * share,
		})),
		WIREFRAME_ACCENT,
		2,
		scope,
	);
}

function paintBars(plot: Box, base: number, scope: Scope, id: string): SceneElement[] {
	const slot = (plot.width - 16) / BAR_SHARES.length;
	return BAR_SHARES.map((share, index) => {
		const barHeight = Math.round((plot.height - 8) * share);
		return shape(
			`${id}:bar-${index}`,
			"chart-bar",
			{
				x: Math.round(plot.x + 8 + slot * index + slot * 0.2),
				y: base - barHeight,
				width: Math.max(4, Math.round(slot * 0.6)),
				height: barHeight,
			},
			REGION,
			{ fill: PLACEHOLDER, stroke: PLACEHOLDER },
			"Bar",
			scope,
		);
	});
}

export function paintColumnTable(
	look: Extract<WireframeLook, { kind: "column-table" }>,
	box: Box,
	scope: Scope,
	id: string,
): SceneElement[] {
	const { headers, columns, texts, headHeight, rows, rowHeight } = look;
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
	let x = box.x;
	const lefts = columns.map((column) => {
		const left = x;
		x += column;
		return left;
	});
	texts.forEach((text, index) =>
		elements.push(
			freeText(
				`${id}:header-${index}`,
				text,
				LABEL,
				{
					x: lefts[index]! + FIELD_PAD,
					y: box.y + Math.round((headHeight - text.height) / 2),
					width: text.width,
				},
				"left",
				INK,
				scope,
			),
		),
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
	box: Box,
	scope: Scope,
	id: string,
): SceneElement[] {
	const { headers, texts, headerWidth, fieldHeights, recordHeight, rows } = look;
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
	for (let row = 0; row < rows; row += 1) {
		let top = box.y + row * recordHeight + 8;
		if (row > 0)
			elements.push(
				line(
					`${id}:rule-${row}`,
					[
						{ x: box.x, y: top - 8 },
						{ x: box.x + box.width, y: top - 8 },
					],
					PLACEHOLDER,
					1,
					scope,
				),
			);
		texts.forEach((text, index) => {
			const fieldHeight = fieldHeights[index]!;
			elements.push(
				freeText(
					`${id}:header-${row}-${index}`,
					text,
					LABEL,
					{
						x: box.x + FIELD_PAD,
						y: top + Math.round((fieldHeight - text.height) / 2),
						width: text.width,
					},
					"left",
					MUTED,
					scope,
				),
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
			top += fieldHeight;
		});
	}
	return elements;
}
