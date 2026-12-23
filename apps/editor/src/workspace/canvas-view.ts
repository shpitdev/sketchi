import { type CanvasSpec, wrapTextToWidth } from "@sketchi/drawing";
import type { Html } from "effect/ui/html";

import { type Box, editableText, elementById, labelOf } from "../drawing/canvas-edits";
import { elementBox } from "../drawing/hit-test";
import { AttachCanvas } from "./attach-canvas";
import { DrawingView } from "./drawing-view";
import { withGesture } from "./gesture-edits";
import { Icon, IconButton, type IconName } from "./icon-view";
import { canvasKeyMessage, TOOL_KEYS, ZOOM_STEP } from "./keyboard";
import { OverlayView } from "./overlay-view";
import { CanvasRegion, RenameField } from "./workspace-commands";
import { type Pointer, WorkspaceMessage as Message } from "./workspace-messages";
import {
	type Camera,
	type Drawing,
	drawingOf,
	isEdited,
	type Tool,
	type WorkspaceModel,
} from "./workspace-model";

type H = Html.H<Message>;

const TOOLS: readonly { readonly icon: IconName; readonly label: string; readonly tool: Tool }[] = [
	{ icon: "select", label: "Select", tool: "select" },
	{ icon: "hand", label: "Pan", tool: "hand" },
	{ icon: "rectangle", label: "Rectangle", tool: "rectangle" },
	{ icon: "ellipse", label: "Ellipse", tool: "ellipse" },
	{ icon: "diamond", label: "Diamond", tool: "diamond" },
	{ icon: "connector", label: "Connector", tool: "connector" },
];

const RENAME_LEAST_WIDTH = 96;
const RENAME_PADDING = 14;
const PHONE_WIDTH = 620;

const pointerOf = (payload: Html.PointerPayload): Pointer => ({
	button: payload.button,
	id: payload.pointerId,
	isTouch: payload.pointerType === "touch",
	shift: payload.shift,
	x: payload.x,
	y: payload.y,
});

const onScreen = (box: Box, camera: Camera): Box => ({
	x: (box.x - camera.x) * camera.zoom,
	y: (box.y - camera.y) * camera.zoom,
	width: box.width * camera.zoom,
	height: box.height * camera.zoom,
});

const ToolBar = (h: H, tool: Tool) =>
	h.div
		.class("editor-bar editor-tools")
		.attrs({ "aria-label": "Drawing tools", role: "toolbar" })
		.children(
			TOOLS.map((entry) => {
				const key = TOOL_KEYS[entry.tool].toUpperCase();
				return IconButton(h, entry.icon, entry.label, { aria: key, shown: key })
					.key(entry.tool)
					.attr("aria-pressed", `${entry.tool === tool}`)
					.on("click", Message.ChoseTool({ tool: entry.tool }));
			}),
		);

const HistoryBar = (h: H, drawing: Drawing) =>
	h.div
		.class("editor-bar editor-history")
		.attrs({ "aria-label": "History", role: "toolbar" })
		.children(
			IconButton(h, "undo", "Undo", { aria: "Control+Z", shown: "Ctrl+Z" })
				.disabled(drawing.past.length === 0)
				.on("click", Message.ClickedUndo()),
			IconButton(h, "redo", "Redo", { aria: "Control+Shift+Z", shown: "Ctrl+Shift+Z" })
				.disabled(drawing.future.length === 0)
				.on("click", Message.ClickedRedo()),
			IconButton(h, "reset", "Reset sample")
				.disabled(!isEdited(drawing))
				.on("click", Message.ClickedReset()),
		);

const ZoomBar = (h: H, zoom: number) =>
	h.div
		.class("editor-bar editor-zoom")
		.attrs({ "aria-label": "Zoom", role: "toolbar" })
		.children(
			IconButton(h, "zoomOut", "Zoom out", { aria: "-", shown: "−" }).on(
				"click",
				Message.ClickedZoom({ factor: 1 / ZOOM_STEP }),
			),
			h.button
				.class("editor-zoom-level")
				.attrs({
					"aria-label": `Zoom ${Math.round(zoom * 100)}%, set to 100%`,
					title: "Set to 100% (0)",
					type: "button",
				})
				.on("click", Message.ClickedActualSize())
				.children(`${Math.round(zoom * 100)}%`),
			IconButton(h, "zoomIn", "Zoom in", { aria: "+", shown: "+" }).on(
				"click",
				Message.ClickedZoom({ factor: ZOOM_STEP }),
			),
			IconButton(h, "fit", "Fit drawing", { aria: "1", shown: "1" }).on(
				"click",
				Message.ClickedFit(),
			),
		);

const SelectionBar = (h: H, model: WorkspaceModel, canvas: CanvasSpec) => {
	const { gesture, selection } = model;
	if (selection.length === 0 || gesture._tag !== "Idle" || model.draft) return undefined;
	const [first, second, ...others] = selection;
	const isNode = (id: string | undefined) =>
		id !== undefined && elementById(canvas, id)?.type === "node";
	const canRename =
		first !== undefined && second === undefined && editableText(canvas, first) !== undefined;
	const canConnect = isNode(first) && isNode(second) && others.length === 0;
	return h.div
		.class("editor-bar editor-selection-bar")
		.attrs({ "aria-label": "Selection", role: "toolbar" })
		.children(
			canRename &&
				IconButton(h, "rename", "Rename", { aria: "Enter", shown: "Enter" })
					.key("rename")
					.on("click", Message.StartedRename({ id: first })),
			canConnect &&
				IconButton(h, "connector", "Connect these shapes")
					.key("connect")
					.on("click", Message.ConnectedSelection()),
			IconButton(h, "duplicate", "Duplicate", { aria: "Control+D", shown: "Ctrl+D" })
				.key("duplicate")
				.on("click", Message.DuplicatedSelection()),
			h.button
				.key("copy")
				.class("editor-bar-button")
				.attrs({
					"aria-keyshortcuts": "Control+C",
					title: "Copy selection for Excalidraw (Ctrl+C)",
					type: "button",
				})
				.on("click", Message.ClickedCopy({ isWholeDrawing: false }))
				.children(Icon(h, "copy"), "Copy"),
			IconButton(h, "remove", "Delete", { aria: "Delete", shown: "Del" })
				.key("remove")
				.on("click", Message.DeletedSelection()),
		);
};

const RenameBox = (h: H, model: WorkspaceModel, canvas: CanvasSpec, camera: Camera) => {
	const { draft } = model;
	const element = draft && elementById(canvas, draft.id);
	if (!draft || !element) return undefined;
	const label = element.type === "text" ? element : labelOf(canvas, element.id);
	const around = elementBox(element);
	const box = onScreen(
		element.type === "arrow" || element.type === "line"
			? label
				? elementBox(label)
				: { x: around.x + around.width / 2, y: around.y + around.height / 2, width: 0, height: 0 }
			: element.type === "frame"
				? { ...around, height: 0 }
				: around,
		camera,
	);
	// Phones zoom the whole page into a field with text smaller than 16px.
	const smallest = (model.viewport?.width ?? 0) < PHONE_WIDTH ? 16 : 13;
	const fontSize = Math.max(smallest, (label?.fontSize ?? 14) * camera.zoom);
	const width = Math.max(RENAME_LEAST_WIDTH, box.width);
	const lines = wrapTextToWidth(draft.text, width - 2 * fontSize, fontSize).split("\n").length;
	const height = Math.max(box.height, lines * fontSize * 1.35 + RENAME_PADDING);
	return h.textarea
		.key("rename")
		.ref(RenameField)
		.class("editor-rename")
		.attrs({ "aria-label": "Label", enterkeyhint: "done", spellcheck: "true" })
		.style({
			fontSize: `${fontSize}px`,
			height: `${height}px`,
			left: `${box.x + box.width / 2 - width / 2}px`,
			top: `${box.y + box.height / 2 - height / 2}px`,
			width: `${width}px`,
		})
		.value(draft.text)
		.on("input", ({ value }) => Message.UpdatedDraft({ text: value }))
		.on("blur", Message.CommittedDraft())
		.on(
			"keydown",
			({ composing, key, shift }) => {
				if (composing) return undefined;
				if (key === "Escape") return Message.CancelledDraft();
				return key === "Enter" && !shift ? Message.CommittedDraft() : undefined;
			},
			{ preventDefault: true },
		);
};

function selectionText(canvas: CanvasSpec, selection: readonly string[]): string {
	const [id, ...others] = selection;
	if (id === undefined) return "";
	if (others.length > 0) return `${selection.length} elements selected`;
	const element = elementById(canvas, id);
	const text = editableText(canvas, id);
	const kind =
		element?.type === "node"
			? element.shape
			: element?.type === "arrow"
				? "connector"
				: element?.type;
	return `${kind ?? "element"} ${text ?? ""} selected`;
}

export const CanvasView = (h: H, model: WorkspaceModel) => {
	const drawing = drawingOf(model);
	const { camera, present } = drawing;
	const { draft, gesture, notice, selection } = model;
	const canvas = withGesture(present, gesture);
	const isPanning = model.tool === "hand" || model.isSpaceHeld || gesture._tag === "Panning";
	const isDrawing = model.tool !== "select" && model.tool !== "hand";
	const surface = h.div
		.ref(CanvasRegion)
		.class("editor-surface")
		.class(isPanning && "editor-surface--pan")
		.class(isDrawing && !isPanning && "editor-surface--draw")
		.attrs({
			"aria-describedby": "canvas-keys",
			"aria-label": `${present.title} drawing`,
			role: "application",
			tabindex: "0",
		})
		.style({ backgroundColor: present.backgroundColor })
		.onMount(AttachCanvas({ canvas: present, isEdited: hasEdits(model), selection }))
		.on("pointerdown", (payload) => Message.PressedCanvas({ pointer: pointerOf(payload) }), {
			capturePointer: true,
		})
		.on("pointermove", (payload) =>
			gesture._tag === "Idle" ? undefined : Message.MovedPointer({ pointer: pointerOf(payload) }),
		)
		.on("pointerup", (payload) => Message.ReleasedPointer({ pointer: pointerOf(payload) }))
		.on("pointercancel", ({ pointerId }) => Message.LostPointer({ id: pointerId }))
		.on("dblclick", ({ x, y }) => Message.DoublePressedCanvas({ at: { x, y } }))
		.on("keydown", (key) => canvasKeyMessage(model, key), { preventDefault: true })
		.on("keyup", ({ key }) =>
			key === " " && model.isSpaceHeld ? Message.HeldSpace({ isHeld: false }) : undefined,
		)
		.children(
			h.svg
				.class("editor-svg")
				.attr("aria-hidden", "true")
				.children(
					h.g
						.attr("transform", `scale(${camera.zoom}) translate(${-camera.x} ${-camera.y})`)
						.children(
							model.viewport !== null && DrawingView(h, canvas),
							OverlayView(h, canvas, draft ? [] : selection, gesture, camera.zoom),
						),
				),
		);
	return h.section
		.class("editor-canvas")
		.attr("aria-label", "Canvas")
		.children(
			surface,
			h.p
				.class("editor-hidden")
				.attr("id", "canvas-keys")
				.children(
					"Tab moves between elements. Enter renames. Arrow keys move, and Alt with an arrow key resizes. Delete removes.",
				),
			h.p
				.class("editor-hidden")
				.attrs({ "aria-live": "polite" })
				.children(selectionText(canvas, selection)),
			RenameBox(h, model, canvas, camera),
			h.lazy(ToolBar, model.tool),
			HistoryBar(h, drawing),
			ZoomBar(h, camera.zoom),
			SelectionBar(h, model, canvas),
			h.div
				.class("editor-notices")
				.attr("role", "status")
				.children(
					notice &&
						h.p
							.key(`${notice.id}`)
							.class("editor-notice")
							.class(notice.isProblem && "editor-notice--problem")
							.children(notice.text),
				),
		);
};

const hasEdits = (model: WorkspaceModel) => Object.values(model.drawings).some(isEdited);
