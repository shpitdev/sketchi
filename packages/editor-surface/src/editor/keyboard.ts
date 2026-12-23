import { type Html, HtmlKeyboard } from "effect/ui/html";

import { reachable } from "../scene/hit-test";
import { canResize } from "../scene/scene-edits";
import { elementById } from "../scene/scene-elements";
import { EditorMessage as Message } from "./editor-messages";
import type { EditorModel, Tool } from "./editor-model";

export const TOOL_KEYS = {
	select: "v",
	hand: "h",
	rectangle: "r",
	ellipse: "o",
	diamond: "d",
	connector: "a",
} as const satisfies Record<Tool, string>;

export const ZOOM_STEP = 1.25;
const NUDGE = 5;
const LONG_NUDGE = 25;
const ARROWS: Readonly<Record<string, readonly [x: number, y: number]>> = {
	ArrowDown: [0, 1],
	ArrowLeft: [-1, 0],
	ArrowRight: [1, 0],
	ArrowUp: [0, -1],
};

/** Letters arrive in capitals when Shift or Caps Lock is on, and shortcuts match them exactly. */
const eitherCase = (row: HtmlKeyboard.Shortcut<Message>): HtmlKeyboard.Shortcut<Message>[] => [
	row,
	{ ...row, key: row.key.toUpperCase() },
];

const viewShortcuts: readonly HtmlKeyboard.Shortcut<Message>[] = [
	{ key: "+", message: Message.ClickedZoom({ factor: ZOOM_STEP }), repeat: true },
	{ key: "=", message: Message.ClickedZoom({ factor: ZOOM_STEP }), repeat: true },
	{ key: "-", message: Message.ClickedZoom({ factor: 1 / ZOOM_STEP }), repeat: true },
	{ key: "0", message: Message.ClickedActualSize() },
	{ key: "1", message: Message.ClickedFit() },
];

/** Shortcuts that work anywhere in the editor, apart from text fields. */
export const editShortcuts: readonly HtmlKeyboard.Shortcut<Message>[] = [
	...Object.entries(TOOL_KEYS).flatMap(([tool, key]) =>
		eitherCase({ key, message: Message.ChoseTool({ tool: tool as Tool }) }),
	),
	...eitherCase({
		key: "z",
		mod: true,
		shift: false,
		message: Message.ClickedUndo(),
		repeat: true,
	}),
	...eitherCase({ key: "z", mod: true, shift: true, message: Message.ClickedRedo(), repeat: true }),
	...eitherCase({ key: "y", mod: true, message: Message.ClickedRedo(), repeat: true }),
	...eitherCase({ key: "d", mod: true, message: Message.DuplicatedSelection() }),
	{ key: "Delete", message: Message.DeletedSelection() },
	{ key: "Backspace", message: Message.DeletedSelection() },
	{ key: "Escape", message: Message.PressedEscape() },
	...viewShortcuts,
];

export const shortcutMessage = {
	editing: HtmlKeyboard.shortcuts(editShortcuts),
	viewing: HtmlKeyboard.shortcuts(viewShortcuts),
};

/** The element Tab moves to, or undefined at either end so focus can leave the canvas. */
function steppedTo(model: EditorModel, step: 1 | -1): string | undefined {
	const order = reachable(model.present)
		.toReversed()
		.map(({ id }) => id);
	const last = model.selection.at(step === 1 ? -1 : 0);
	if (last === undefined) return step === 1 ? order[0] : undefined;
	return order[order.indexOf(last) + step];
}

const scrolling = ([x, y]: readonly [x: number, y: number], step: number) =>
	Message.ScrolledCanvas({ by: { x: x * step * 8, y: y * step * 8 } });

/** Keys for the canvas itself; buttons and tabs keep their own meaning for these. */
export function canvasKeyMessage(
	model: EditorModel,
	key: Html.KeyPayload,
	isReadOnly: boolean,
): Message | undefined {
	if (key.editable || key.composing) return undefined;
	if (isReadOnly) {
		const towards = key.ctrl || key.meta ? undefined : ARROWS[key.key];
		return towards && scrolling(towards, key.shift ? LONG_NUDGE : NUDGE);
	}
	const [selected, ...others] = model.selection;
	if ((key.ctrl || key.meta) && key.key.toLowerCase() === "a") return Message.SelectedAll();
	if (key.ctrl || key.meta) return undefined;
	if (key.key === " ") return Message.HeldSpace({ isHeld: true });
	if (key.key === "Tab") {
		const id = steppedTo(model, key.shift ? -1 : 1);
		return id === undefined ? undefined : Message.SteppedSelection({ id });
	}
	if (key.key === "Enter" || key.key === "F2") {
		if (model.tool !== "select" && key.key === "Enter") return Message.PlacedShape();
		return selected === undefined || others.length > 0
			? undefined
			: Message.StartedRename({ id: selected });
	}
	const arrow = ARROWS[key.key];
	if (!arrow) return undefined;
	const step = key.shift ? LONG_NUDGE : NUDGE;
	const by = { x: arrow[0] * step, y: arrow[1] * step };
	if (selected === undefined) return scrolling(arrow, step);
	const element = elementById(model.present, selected);
	return key.alt && element && canResize(element) && others.length === 0
		? Message.StretchedSelection({ by })
		: Message.NudgedSelection({ by });
}
