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
	LINE_HEIGHT,
	PLACEHOLDER_MEASURE,
	PLACEHOLDER_PITCH,
	SMALL,
} from "../layout/device-metrics";
import { type Box, type Laid, type WireframeLook } from "../layout/laid-component";
import { type TextAlign } from "../layout/layout-context";
import { listTops, type PlacedText } from "../layout/mark-placement";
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

export function paintComponent(
	item: Laid,
	box: Box,
	texts: readonly PlacedText[],
	scope: Scope,
	id: string,
): SceneElement[] {
	const { component, look } = item;
	switch (look.kind) {
		case "heading":
			return [freeText(`${id}:text`, texts[0]!, INK, scope)];
		case "text":
			return [freeText(`${id}:text`, texts[0]!, TEXT, scope)];
		case "text-lines":
			return paintTextLines(look.lines, look.align, box, scope, id);
		case "link":
			return paintLink(component, texts[0]!, box, scope, id);
		case "badge":
			return paintBadge(component, texts[0]!, box, scope, id);
		case "button":
			return paintButton(component, look.text, box, scope, id);
		case "field":
			return paintField(component, look, texts, box, scope, id);
		case "choice":
			return paintChoice(component, texts[0]!, box, scope, id);
		case "toggle":
			return paintToggle(component, texts[0]!, box, scope, id);
		case "tabs":
		case "nav":
			return paintItems(component, look, texts, box, scope, id);
		case "breadcrumbs":
			return [freeText(`${id}:text`, texts[0]!, MUTED, scope)];
		case "avatar":
			return paintAvatar(component, look.size, box, scope, id);
		case "icon":
			return paintIcon(component, look.hit, texts[0], box, scope, id);
		case "image":
			return paintImage(component, look.label, texts[0], box, scope, id);
		case "chart":
			return paintChart(component, look, texts[0], box, scope, id);
		case "column-table":
			return paintColumnTable(look, texts, box, scope, id);
		case "record-table":
			return paintRecordTable(look, texts, box, scope, id);
		case "list":
			return paintList(look.texts, texts, box, scope, id);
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
			return paintContainer(component, look, texts, box, scope, id);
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
	placed: PlacedText,
	box: Box,
	scope: Scope,
	id: string,
): SceneElement[] {
	const { text, align } = placed;
	const color = component.disabled ? MUTED : WIREFRAME_ACCENT;
	const top = placed.box.y;
	const left = align === "center" ? box.x + (box.width - text.width) / 2 : box.x;
	const lastLine = text.text.split("\n").at(-1) ?? "";
	const underline = paintedWidth(lastLine, BODY);
	const underlineLeft = align === "center" ? box.x + (box.width - underline) / 2 : left;
	return [
		freeText(`${id}:text`, placed, color, scope),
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
	placed: PlacedText,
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
		freeText(`${id}:text`, placed, TEXT, scope),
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
	placed: PlacedText | undefined,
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
	if (placed) elements.push(freeText(`${id}:text`, placed, TEXT, scope));
	return elements;
}

function paintList(
	texts: readonly Wrapped[],
	placed: readonly PlacedText[],
	box: Box,
	scope: Scope,
	id: string,
): SceneElement[] {
	const tops = listTops(texts, box);
	return placed.flatMap((text, index) => [
		shape(
			`${id}:bullet-${index}`,
			"bullet",
			{
				x: box.x + 2,
				y: tops[index]! + (BODY * LINE_HEIGHT - BULLET) / 2,
				width: BULLET,
				height: BULLET,
			},
			WIDGET,
			{ fill: TEXT, stroke: TEXT, shape: "ellipse" },
			"•",
			scope,
		),
		freeText(`${id}:item-${index}`, text, TEXT, scope),
	]);
}

function paintContainer(
	component: WireframeComponent,
	look: Extract<WireframeLook, { kind: "container" }>,
	texts: readonly PlacedText[],
	box: Box,
	scope: Scope,
	id: string,
): SceneElement[] {
	const type = component.type;
	const title = look.title ? [freeText(`${id}:title`, texts[0]!, INK, scope)] : [];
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
				...title,
			];
		case "modal":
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
				...title,
				freeText(`${id}:close`, texts.at(-1)!, MUTED, scope),
			];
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
				...title,
			];
		default:
			return title;
	}
}
