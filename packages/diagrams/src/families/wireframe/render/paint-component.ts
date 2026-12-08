import { type WireframeComponent } from "../document/wireframe-schemas";
import { orgPersonInitials } from "../../org-chart/document";
import {
	canvasBoundTextBox,
	estimateTextWidth,
	type CanvasElement as SceneElement,
} from "@sketchi/drawing";
import {
	BODY,
	BULLET,
	ICON,
	LABEL,
	LINE_HEIGHT,
	PLACEHOLDER_MEASURE,
	PLACEHOLDER_PITCH,
	SMALL,
} from "../layout/device-metrics";
import { type Box, type Laid, type WireframeLook } from "../layout/laid-component";
import { type TextAlign } from "../layout/layout-context";
import { type Wrapped } from "../layout/text-metrics";
import { paintChoice, paintField, paintItems, paintToggle } from "./paint-form-controls";
import { paintChart, paintColumnTable, paintImage, paintRecordTable } from "./paint-placeholders";
import {
	boundText,
	FILL,
	FILL_DARK,
	freeText,
	INK,
	line,
	LINE,
	MUTED,
	paintedWidth,
	PLACEHOLDER,
	REGION,
	type Scope,
	shape,
	STROKE,
	TEXT,
	WHITE,
	WIDGET,
	WIREFRAME_ACCENT,
} from "./scene-shapes";

export function paintComponent(item: Laid, box: Box, scope: Scope, id: string): SceneElement[] {
	const { component, look } = item;
	switch (look.kind) {
		case "heading":
			return [freeText(`${id}:text`, look.text, look.size, box, look.align, INK, scope)];
		case "text":
			return [freeText(`${id}:text`, look.text, BODY, box, look.align, TEXT, scope)];
		case "text-lines":
			return paintTextLines(look.lines, look.align, box, scope, id);
		case "link":
			return paintLink(component, look.text, look.align, box, scope, id);
		case "badge":
			return paintBadge(component, look.text, box, scope, id);
		case "button":
			return paintButton(component, look.text, box, scope, id);
		case "field":
			return paintField(component, look, box, scope, id);
		case "choice":
			return paintChoice(component, look.text, box, scope, id);
		case "toggle":
			return paintToggle(component, look.text, box, scope, id);
		case "tabs":
		case "nav":
			return paintItems(component, look, box, scope, id);
		case "breadcrumbs":
			return [freeText(`${id}:text`, look.text, LABEL, box, "left", MUTED, scope)];
		case "avatar":
			return paintAvatar(component, look.size, box, scope, id);
		case "icon":
			return paintIcon(component, look.hit, look.text, box, scope, id);
		case "image":
			return paintImage(component, look.label, box, scope, id);
		case "chart":
			return paintChart(component, look, box, scope, id);
		case "column-table":
			return paintColumnTable(look, box, scope, id);
		case "record-table":
			return paintRecordTable(look, box, scope, id);
		case "list":
			return paintList(look.texts, box, scope, id);
		case "divider":
			return [
				line(
					`${id}:line`,
					[
						{ x: box.x, y: box.y + 0.5 },
						{ x: box.x + box.width, y: box.y + 0.5 },
					],
					LINE,
					1,
					scope,
				),
			];
		case "container":
			return paintContainer(component, look, box, scope, id);
	}
}

function paintTextLines(
	lines: number,
	align: TextAlign,
	box: Box,
	scope: Scope,
	id: string,
): SceneElement[] {
	const span = Math.min(box.width, PLACEHOLDER_MEASURE);
	const left = align === "center" ? box.x + (box.width - span) / 2 : box.x;
	return Array.from({ length: lines }, (_, index) => {
		const share =
			index === lines - 1 && lines > 1 ? 0.6 : [1, 0.94, 0.97, 0.9, 0.96, 0.92, 0.98][index % 7]!;
		const length = Math.max(8, Math.round(span * share));
		const start = align === "center" ? left + (span - length) / 2 : left;
		const y = box.y + PLACEHOLDER_PITCH * index + PLACEHOLDER_PITCH / 2;
		return line(
			`${id}:line-${index}`,
			[
				{ x: start + 2, y },
				{ x: start + length - 2, y },
			],
			PLACEHOLDER,
			4,
			scope,
		);
	});
}

function paintLink(
	component: WireframeComponent,
	text: Wrapped,
	align: TextAlign,
	box: Box,
	scope: Scope,
	id: string,
): SceneElement[] {
	const color = component.disabled ? MUTED : WIREFRAME_ACCENT;
	const top = box.y + Math.round((box.height - text.height - 3) / 2);
	const left = align === "center" ? box.x + (box.width - text.width) / 2 : box.x;
	const lastLine = text.text.split("\n").at(-1) ?? "";
	const underline = paintedWidth(lastLine, BODY);
	const underlineLeft = align === "center" ? box.x + (box.width - underline) / 2 : left;
	return [
		freeText(`${id}:text`, text, BODY, { x: box.x, y: top, width: box.width }, align, color, scope),
		line(
			`${id}:underline`,
			[
				{ x: underlineLeft, y: top + text.height + 2 },
				{ x: underlineLeft + underline, y: top + text.height + 2 },
			],
			color,
			1,
			scope,
		),
	];
}

function paintBadge(
	component: WireframeComponent,
	text: Wrapped,
	box: Box,
	scope: Scope,
	id: string,
): SceneElement[] {
	return [
		shape(
			`${id}:box`,
			"badge",
			box,
			WIDGET,
			{ fill: FILL, stroke: LINE },
			component.text ?? "",
			scope,
		),
		freeText(
			`${id}:text`,
			text,
			SMALL,
			{ x: box.x, y: box.y + Math.round((box.height - text.height) / 2), width: box.width },
			"center",
			TEXT,
			scope,
		),
	];
}

function paintButton(
	component: WireframeComponent,
	text: string,
	box: Box,
	scope: Scope,
	id: string,
): SceneElement[] {
	const primary = component.variant === "primary";
	const disabled = component.disabled === true;
	const fill = disabled ? FILL : primary ? WIREFRAME_ACCENT : WHITE;
	const stroke = disabled ? LINE : primary ? WIREFRAME_ACCENT : STROKE;
	const color = disabled ? MUTED : primary ? WHITE : INK;
	const node = shape(
		`${id}:box`,
		"button",
		box,
		WIDGET,
		{ fill, stroke },
		component.text ?? "",
		scope,
	);
	return [node, boundText(`${id}:label`, node, text, BODY, box.width - 32, color, scope)];
}

function paintAvatar(
	component: WireframeComponent,
	size: number,
	box: Box,
	scope: Scope,
	id: string,
): SceneElement[] {
	const node = shape(
		`${id}:box`,
		"avatar",
		box,
		WIDGET,
		{ fill: FILL_DARK, stroke: STROKE, shape: "ellipse" },
		component.label ?? "Avatar",
		scope,
	);
	if (!component.label) return [node];
	const room = canvasBoundTextBox(node).width;
	let initials = orgPersonInitials(component.label);
	if (estimateTextWidth(initials, SMALL) + 24 > size) initials = [...initials][0] ?? "?";
	return [node, boundText(`${id}:label`, node, initials, SMALL, room, INK, scope)];
}

function paintIcon(
	component: WireframeComponent,
	hit: number,
	text: Wrapped | undefined,
	box: Box,
	scope: Scope,
	id: string,
): SceneElement[] {
	const glyph: Box = {
		x: box.x + (hit - ICON) / 2,
		y: box.y + Math.round((box.height - ICON) / 2),
		width: ICON,
		height: ICON,
	};
	const elements: SceneElement[] = [
		shape(
			`${id}:box`,
			"icon",
			glyph,
			WIDGET,
			{ fill: FILL_DARK, stroke: STROKE, shape: "ellipse" },
			component.label ?? "Icon",
			scope,
		),
	];
	if (text)
		elements.push(
			freeText(
				`${id}:text`,
				text,
				BODY,
				{
					x: box.x + hit + 8,
					y: box.y + Math.round((box.height - text.height) / 2),
					width: text.width,
				},
				"left",
				TEXT,
				scope,
			),
		);
	return elements;
}

function paintList(texts: readonly Wrapped[], box: Box, scope: Scope, id: string): SceneElement[] {
	let y = box.y;
	return texts.flatMap((text, index) => {
		const top = y;
		y += text.height + 8;
		return [
			shape(
				`${id}:bullet-${index}`,
				"bullet",
				{
					x: box.x + 2,
					y: top + (BODY * LINE_HEIGHT - BULLET) / 2,
					width: BULLET,
					height: BULLET,
				},
				WIDGET,
				{ fill: TEXT, stroke: TEXT, shape: "ellipse" },
				"•",
				scope,
			),
			freeText(
				`${id}:item-${index}`,
				text,
				BODY,
				{ x: box.x + BULLET + 12, y: top, width: text.width },
				"left",
				TEXT,
				scope,
			),
		];
	});
}

function containerTitleText(
	look: Extract<WireframeLook, { kind: "container" }>,
	box: Box,
	scope: Scope,
	id: string,
): SceneElement[] {
	const { title, titleSize, pad, contentWidth, close, textAlign } = look;
	return title
		? [
				freeText(
					`${id}:title`,
					title,
					titleSize,
					{ x: box.x + pad.x, y: box.y + pad.y, width: close ? contentWidth - 32 : contentWidth },
					textAlign,
					INK,
					scope,
				),
			]
		: [];
}

function paintContainer(
	component: WireframeComponent,
	look: Extract<WireframeLook, { kind: "container" }>,
	box: Box,
	scope: Scope,
	id: string,
): SceneElement[] {
	const type = component.type;
	switch (type) {
		case "card":
			return [
				shape(
					`${id}:box`,
					"card",
					box,
					WIDGET,
					{ fill: WHITE, stroke: LINE },
					component.title ?? "Card",
					scope,
				),
				...containerTitleText(look, box, scope, id),
			];
		case "modal": {
			const mark = look.close!;
			return [
				shape(
					`${id}:box`,
					"modal",
					box,
					WIDGET,
					{ fill: WHITE, stroke: STROKE, strokeWidth: 2 },
					component.title ?? "Dialog",
					scope,
				),
				...containerTitleText(look, box, scope, id),
				freeText(
					`${id}:close`,
					mark,
					20,
					{
						x: box.x + box.width - look.pad.x - mark.width,
						y: box.y + look.pad.y,
						width: mark.width,
					},
					"left",
					MUTED,
					scope,
				),
			];
		}
		case "header":
		case "footer":
		case "sidebar":
			return [
				shape(
					`${id}:box`,
					type,
					box,
					REGION,
					{ fill: FILL, stroke: LINE },
					component.title ?? type,
					scope,
				),
				...containerTitleText(look, box, scope, id),
			];
		default:
			return containerTitleText(look, box, scope, id);
	}
}
