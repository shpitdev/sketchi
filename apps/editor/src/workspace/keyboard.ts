import type { Html, HtmlKeyboard } from "effect/ui/html";

import { elementById } from "../drawing/canvas-edits";
import { reachable } from "../drawing/hit-test";
import { WorkspaceMessage as Message } from "./workspace-messages";
import { drawingOf, type Tool, type WorkspaceModel } from "./workspace-model";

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

/** Shortcuts that work wherever the focus is, apart from text fields. */
export const pageShortcuts: readonly HtmlKeyboard.Shortcut<Message>[] = [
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
	{ key: "+", message: Message.ClickedZoom({ factor: ZOOM_STEP }), repeat: true },
	{ key: "=", message: Message.ClickedZoom({ factor: ZOOM_STEP }), repeat: true },
	{ key: "-", message: Message.ClickedZoom({ factor: 1 / ZOOM_STEP }), repeat: true },
	{ key: "0", message: Message.ClickedActualSize() },
	{ key: "1", message: Message.ClickedFit() },
];

/** The element Tab moves to, or undefined at either end so focus can leave the canvas. */
function steppedTo(model: WorkspaceModel, step: 1 | -1): string | undefined {
	const order = reachable(drawingOf(model).present)
		.toReversed()
		.map(({ id }) => id);
	const last = model.selection.at(step === 1 ? -1 : 0);
	if (last === undefined) return step === 1 ? order[0] : undefined;
	return order[order.indexOf(last) + step];
}

/** Keys for the canvas itself; buttons and tabs keep their own meaning for these. */
export function canvasKeyMessage(model: WorkspaceModel, key: Html.KeyPayload): Message | undefined {
	if (key.editable || key.composing) return undefined;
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
	if (selected === undefined) return Message.ScrolledCanvas({ by: { x: by.x * 8, y: by.y * 8 } });
	const isShape = elementById(drawingOf(model).present, selected)?.type === "node";
	return key.alt && isShape && others.length === 0
		? Message.StretchedSelection({ by })
		: Message.NudgedSelection({ by });
}
