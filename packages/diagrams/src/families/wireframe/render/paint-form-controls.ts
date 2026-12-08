import {
	type WireframeComponent,
	type WireframeComponentType,
} from "../document/wireframe-schemas";
import { type CanvasElement as SceneElement } from "@sketchi/drawing";
import {
	BODY,
	BOX,
	FIELD_PAD,
	KNOB,
	LABEL,
	LINE_HEIGHT,
	TAB_PAD,
	TRACK_HEIGHT,
	TRACK_WIDTH,
} from "../layout/device-metrics";
import { type Box, type WireframeLook } from "../layout/laid-component";
import { type Wrapped } from "../layout/text-metrics";
import {
	ACCENT_TINT,
	FILL,
	FILL_DARK,
	freeText,
	INK,
	line,
	LINE,
	MUTED,
	type Scope,
	shape,
	stadium,
	STROKE,
	TEXT,
	WHITE,
	WIDGET,
	WIREFRAME_ACCENT,
} from "./scene-shapes";

export function paintField(
	component: WireframeComponent,
	look: Extract<WireframeLook, { kind: "field" }>,
	box: Box,
	scope: Scope,
	id: string,
): SceneElement[] {
	const { label, text, inside, top, boxHeight } = look;
	const type = component.type;
	const filled = component.value !== undefined;
	const disabled = component.disabled === true;
	const field: Box = { x: box.x, y: box.y + top, width: box.width, height: boxHeight };
	const elements: SceneElement[] = [];
	if (label) elements.push(freeText(`${id}:label`, label, LABEL, box, "left", TEXT, scope));
	elements.push(
		shape(
			`${id}:box`,
			type,
			field,
			WIDGET,
			{ fill: disabled ? FILL : WHITE, stroke: disabled ? LINE : STROKE },
			inside ?? component.label ?? type,
			scope,
		),
	);
	if (text)
		elements.push(
			freeText(
				`${id}:${filled ? "value" : "placeholder"}`,
				text,
				BODY,
				{
					x: field.x + FIELD_PAD,
					y:
						type === "textarea"
							? field.y + 10
							: field.y + Math.round((boxHeight - text.height) / 2),
					width: text.width,
				},
				"left",
				filled && !disabled ? INK : MUTED,
				scope,
			),
		);
	return [...elements, ...fieldMarks(type, field, scope, id)];
}

function fieldMarks(
	type: WireframeComponentType,
	field: Box,
	scope: Scope,
	id: string,
): SceneElement[] {
	const cy = field.y + field.height / 2;
	const right = field.x + field.width;
	if (type === "select")
		return [
			line(
				`${id}:chevron-0`,
				[
					{ x: right - 24, y: cy - 3 },
					{ x: right - 18, y: cy + 3 },
				],
				STROKE,
				2,
				scope,
			),
			line(
				`${id}:chevron-1`,
				[
					{ x: right - 18, y: cy + 3 },
					{ x: right - 12, y: cy - 3 },
				],
				STROKE,
				2,
				scope,
			),
		];
	if (type === "search")
		return [
			shape(
				`${id}:lens`,
				"search-lens",
				{ x: right - 28, y: cy - 7, width: 11, height: 11 },
				WIDGET,
				{ fill: WHITE, stroke: STROKE, shape: "ellipse" },
				"Search",
				scope,
			),
			line(
				`${id}:handle`,
				[
					{ x: right - 18.5, y: cy + 2.5 },
					{ x: right - 14, y: cy + 7 },
				],
				STROKE,
				2,
				scope,
			),
		];
	return [];
}

export function paintChoice(
	component: WireframeComponent,
	text: Wrapped,
	box: Box,
	scope: Scope,
	id: string,
): SceneElement[] {
	const top = box.y + Math.round((box.height - Math.max(BOX, text.height)) / 2);
	const boxTop =
		top +
		(text.lines > 1
			? Math.max(0, Math.round((BODY * LINE_HEIGHT - BOX) / 2))
			: Math.round((Math.max(BOX, text.height) - BOX) / 2));
	const square: Box = { x: box.x, y: boxTop, width: BOX, height: BOX };
	const marks =
		component.type === "checkbox"
			? paintCheckbox(component, square, scope, id)
			: paintRadio(component, square, scope, id);
	return [
		...marks,
		freeText(
			`${id}:text`,
			text,
			BODY,
			{
				x: box.x + BOX + 8,
				y: top + Math.round((Math.max(BOX, text.height) - text.height) / 2),
				width: text.width,
			},
			"left",
			INK,
			scope,
		),
	];
}

function paintCheckbox(
	component: WireframeComponent,
	square: Box,
	scope: Scope,
	id: string,
): SceneElement[] {
	const on = component.checked === true;
	const elements: SceneElement[] = [
		shape(
			`${id}:box`,
			"checkbox",
			square,
			WIDGET,
			on ? { fill: WIREFRAME_ACCENT, stroke: WIREFRAME_ACCENT } : { fill: WHITE, stroke: STROKE },
			component.label ?? "",
			scope,
		),
	];
	if (on)
		elements.push(
			line(
				`${id}:check-0`,
				[
					{ x: square.x + 4, y: square.y + 9 },
					{ x: square.x + 8, y: square.y + 13 },
				],
				WHITE,
				2,
				scope,
			),
			line(
				`${id}:check-1`,
				[
					{ x: square.x + 8, y: square.y + 13 },
					{ x: square.x + 14, y: square.y + 5 },
				],
				WHITE,
				2,
				scope,
			),
		);
	return elements;
}

function paintRadio(
	component: WireframeComponent,
	square: Box,
	scope: Scope,
	id: string,
): SceneElement[] {
	const on = component.checked === true;
	const elements: SceneElement[] = [
		shape(
			`${id}:box`,
			"radio",
			square,
			WIDGET,
			{ fill: WHITE, stroke: on ? WIREFRAME_ACCENT : STROKE, shape: "ellipse" },
			component.label ?? "",
			scope,
		),
	];
	if (on)
		elements.push(
			shape(
				`${id}:dot`,
				"radio-dot",
				{ x: square.x + 5, y: square.y + 5, width: 8, height: 8 },
				WIDGET,
				{ fill: WIREFRAME_ACCENT, stroke: WIREFRAME_ACCENT, shape: "ellipse" },
				"selected",
				scope,
			),
		);
	return elements;
}

export function paintToggle(
	component: WireframeComponent,
	text: Wrapped,
	box: Box,
	scope: Scope,
	id: string,
): SceneElement[] {
	const on = component.checked === true;
	const track: Box = {
		x: box.x + box.width - TRACK_WIDTH,
		y: box.y + Math.round((box.height - TRACK_HEIGHT) / 2),
		width: TRACK_WIDTH,
		height: TRACK_HEIGHT,
	};
	const knobX = on ? track.x + track.width - 3 - KNOB : track.x + 3;
	return [
		freeText(
			`${id}:text`,
			text,
			BODY,
			{ x: box.x, y: box.y + Math.round((box.height - text.height) / 2), width: text.width },
			"left",
			INK,
			scope,
		),
		{
			...shape(
				`${id}:track`,
				"toggle",
				track,
				WIDGET,
				on
					? { fill: WIREFRAME_ACCENT, stroke: WIREFRAME_ACCENT }
					: { fill: FILL_DARK, stroke: LINE },
				`${component.label ?? "Toggle"}: ${on ? "on" : "off"}`,
				scope,
			),
			shape: "polygon" as const,
			points: stadium(TRACK_WIDTH, TRACK_HEIGHT),
		},
		shape(
			`${id}:knob`,
			"toggle-knob",
			{ x: knobX, y: track.y + (TRACK_HEIGHT - KNOB) / 2, width: KNOB, height: KNOB },
			WIDGET,
			{ fill: WHITE, stroke: on ? WIREFRAME_ACCENT : STROKE, shape: "ellipse" },
			on ? "on" : "off",
			scope,
		),
	];
}

export function paintItems(
	component: WireframeComponent,
	look: Extract<WireframeLook, { kind: "tabs" | "nav" }>,
	box: Box,
	scope: Scope,
	id: string,
): SceneElement[] {
	const { kind, placed, bottoms, used, centered } = look;
	const items = component.items ?? [];
	const elements: SceneElement[] = [];
	const offset = centered && kind === "tabs" ? Math.round((box.width - used) / 2) : 0;
	if (kind === "tabs")
		bottoms.forEach((bottom, index) =>
			elements.push(
				line(
					`${id}:baseline${index ? `-${index}` : ""}`,
					[
						{ x: box.x, y: box.y + bottom + 0.5 },
						{ x: box.x + box.width, y: box.y + bottom + 0.5 },
					],
					LINE,
					1,
					scope,
				),
			),
		);
	placed.forEach(({ item, text, box: itemBox }, index) => {
		const at: Box = {
			x: box.x + offset + itemBox.x,
			y: box.y + itemBox.y,
			width: itemBox.width,
			height: itemBox.height,
		};
		// Of repeated items, the first is the active one.
		const active = component.active === item && items.indexOf(item) === index;
		if (active && kind === "nav")
			elements.push(
				shape(
					`${id}:active`,
					"nav-active",
					at,
					WIDGET,
					{ fill: ACCENT_TINT, stroke: ACCENT_TINT },
					`${item} (active)`,
					scope,
				),
			);
		elements.push(
			freeText(
				`${id}:item-${index}`,
				text,
				BODY,
				{
					x: at.x + TAB_PAD,
					y: at.y + Math.round((at.height - text.height) / 2),
					width: at.width - 2 * TAB_PAD,
				},
				"left",
				active ? WIREFRAME_ACCENT : TEXT,
				scope,
			),
		);
		if (active && kind === "tabs")
			elements.push(
				line(
					`${id}:active`,
					[
						{ x: at.x + 4, y: at.y + at.height - 1 },
						{ x: at.x + at.width - 4, y: at.y + at.height - 1 },
					],
					WIREFRAME_ACCENT,
					2,
					scope,
				),
			);
	});
	return elements;
}
