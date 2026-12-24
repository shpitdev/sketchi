import type { Html } from "effect/ui/html";

import { fontSizeOf } from "../scene/label-layout";
import { selectedGroup } from "../scene/hit-test";
import { editableText, namingElement } from "../scene/scene-edits";
import {
	backgroundOf,
	type Box,
	boxOf,
	customShapeOf,
	drawnBoxOf,
	type DrawingScene,
	elementById,
	isArrow,
	isBindable,
	isFrame,
	isLine,
	isText,
	labelOf,
	middleOfBox,
} from "../scene/scene-elements";
import { AttachCanvas } from "./attach-canvas";
import { marginOf } from "./camera";
import { DrawingView } from "./drawing-view";
import { withGesture } from "./gesture-edits";
import { Icon, IconButton, type IconName } from "./icon-view";
import { canvasKeyMessage, shortcutMessage, TOOL_KEYS, ZOOM_STEP } from "./keyboard";
import { OverlayView } from "./overlay-view";
import { CanvasRegion, RenameField } from "./editor-commands";
import { EditorMessage as Message, type Pointer } from "./editor-messages";
import { EASE_MILLISECONDS, withDraftKept } from "./editor-update";
import { motionIn } from "./redraw";
import { renamePlacement } from "./rename-placement";
import {
	type Camera,
	type EditorModel,
	type EditorProps,
	isEdited,
	type Tool,
} from "./editor-model";

type H = Html.H<Message>;

const TOOLS: readonly { readonly icon: IconName; readonly label: string; readonly tool: Tool }[] = [
	{ icon: "select", label: "Select", tool: "select" },
	{ icon: "hand", label: "Pan", tool: "hand" },
	{ icon: "rectangle", label: "Rectangle", tool: "rectangle" },
	{ icon: "ellipse", label: "Ellipse", tool: "ellipse" },
	{ icon: "diamond", label: "Diamond", tool: "diamond" },
	{ icon: "connector", label: "Connector", tool: "connector" },
];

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
		.class("sketchi-editor-bar sketchi-editor-tools")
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

const FileMenu = (h: H, isReadOnly: boolean) => {
	const menu = h.id("downloads");
	return [
		!isReadOnly &&
			IconButton(h, "open", "Open an Excalidraw file")
				.key("open")
				.on("click", Message.ClickedOpen()),
		IconButton(h, "download", "Download").key("download").attr("popovertarget", menu),
		h.div
			.key("downloads")
			.class("sketchi-editor-menu")
			.attrs({ "aria-label": "Download as", id: menu, popover: "auto", role: "group" })
			.children(
				(
					[
						["PNG image", Message.ClickedImage({ format: "png" })],
						["SVG image", Message.ClickedImage({ format: "svg" })],
						["Excalidraw file", Message.ClickedDownload()],
					] as const
				).map(([label, message]) =>
					h.button
						.key(label)
						.class("sketchi-editor-menu-item")
						.attrs({ popovertarget: menu, popovertargetaction: "hide", type: "button" })
						.on("click", message)
						.children(label),
				),
			),
	];
};

const HistoryBar = (h: H, model: EditorModel, { isReadOnly, resetLabel }: EditorProps) =>
	h.div
		.class("sketchi-editor-bar sketchi-editor-history")
		.attrs({ "aria-label": isReadOnly ? "Drawing" : "Drawing and history", role: "toolbar" })
		.children(
			!isReadOnly && [
				IconButton(h, "undo", "Undo", { aria: "Control+Z", shown: "Ctrl+Z" })
					.key("undo")
					.disabled(model.past.length === 0)
					.on("click", Message.ClickedUndo()),
				IconButton(h, "redo", "Redo", { aria: "Control+Shift+Z", shown: "Ctrl+Shift+Z" })
					.key("redo")
					.disabled(model.future.length === 0)
					.on("click", Message.ClickedRedo()),
				resetLabel !== null &&
					IconButton(h, "reset", resetLabel)
						.key("reset")
						.disabled(!isEdited(model))
						.on("click", Message.ClickedReset()),
			],
			FileMenu(h, isReadOnly),
		);

const ZoomBar = (h: H, zoom: number) =>
	h.div
		.class("sketchi-editor-bar sketchi-editor-zoom")
		.attrs({ "aria-label": "Zoom", role: "toolbar" })
		.children(
			IconButton(h, "zoomOut", "Zoom out", { aria: "-", shown: "−" }).on(
				"click",
				Message.ClickedZoom({ factor: 1 / ZOOM_STEP }),
			),
			h.button
				.class("sketchi-editor-zoom-level")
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

const SelectionBar = (h: H, model: EditorModel, scene: DrawingScene) => {
	const { gesture, selection } = model;
	if (selection.length === 0 || gesture._tag !== "Idle" || model.draft) return undefined;
	const [first, second, ...others] = selection;
	const canJoin = (id: string | undefined) => {
		const element = id === undefined ? undefined : elementById(scene, id);
		return element !== undefined && isBindable(element);
	};
	const canRename =
		first !== undefined && second === undefined && editableText(scene, first) !== undefined;
	const canConnect = canJoin(first) && canJoin(second) && others.length === 0;
	return h.div
		.class("sketchi-editor-bar sketchi-editor-selection-bar")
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
				.class("sketchi-editor-bar-button")
				.attrs({
					"aria-keyshortcuts": "Control+C",
					title: "Copy selection for Excalidraw (Ctrl+C)",
					type: "button",
				})
				.on("click", Message.ClickedCopy())
				.children(Icon(h, "copy"), "Copy"),
			IconButton(h, "remove", "Delete", { aria: "Delete", shown: "Del" })
				.key("remove")
				.on("click", Message.DeletedSelection()),
		);
};

const renamedLabel = ({ draft }: EditorModel, scene: DrawingScene) => {
	const element = draft && elementById(scene, draft.id);
	return element && (isText(element) ? element : labelOf(scene, element.id));
};

const RenameBox = (h: H, model: EditorModel, scene: DrawingScene, props: EditorProps) => {
	const { camera, draft, viewport } = model;
	const element = draft && elementById(scene, draft.id);
	if (!draft || !element || !viewport) return undefined;
	const label = renamedLabel(model, scene);
	const around = drawnBoxOf(element);
	const isStroke = isArrow(element) || (isLine(element) && customShapeOf(element) !== "polygon");
	const box = onScreen(
		isStroke
			? label
				? boxOf(label)
				: { ...middleOfBox(around), height: 0, width: 0 }
			: isFrame(element)
				? { ...around, height: 0 }
				: around,
		camera,
	);
	// Phones zoom the whole page into a field with text smaller than 16px.
	const smallest = viewport.width < PHONE_WIDTH ? 16 : 13;
	const { fontSize, height, left, mostHeight, top, width } = renamePlacement(
		{
			box,
			fontSize: (label ? fontSizeOf(label) : 14) * camera.zoom,
			growsWithText: isStroke || isText(element),
			smallestFontSize: smallest,
			text: draft.text,
		},
		viewport,
		marginOf(props, viewport),
	);
	return h.textarea
		.key("rename")
		.ref(RenameField)
		.class("sketchi-editor-rename")
		.attrs({ "aria-label": "Label", enterkeyhint: "done", rows: "1", spellcheck: "true" })
		.style({
			fontSize: `${fontSize}px`,
			left: `${left}px`,
			maxHeight: `${mostHeight}px`,
			minHeight: `${height}px`,
			top: `${top}px`,
			width: `${width}px`,
		})
		.value(draft.text)
		.on("input", ({ value }) => Message.UpdatedDraft({ text: value }))
		.on("blur", Message.CommittedDraft())
		.on(
			"keydown",
			({ alt, composing, ctrl, key, meta, shift }) => {
				if (composing) return undefined;
				if (key === "Escape") return Message.CancelledDraft();
				const isSave = (ctrl || meta) && !alt && key.toLowerCase() === "s";
				return isSave || (key === "Enter" && !shift) ? Message.CommittedDraft() : undefined;
			},
			{ preventDefault: true },
		);
};

function selectionText(scene: DrawingScene, selection: readonly string[]): string {
	const [id, ...others] = selection;
	const element = id === undefined ? undefined : elementById(scene, id);
	if (!element) return "";
	if (others.length > 0) {
		const group = selectedGroup(scene, selection);
		const naming = group && namingElement(scene, group);
		const name = naming === undefined ? "" : (editableText(scene, naming) ?? "");
		return `${group ? `group ${name}`.trimEnd() + ", " : ""}${selection.length} elements selected`;
	}
	const kind = isArrow(element) ? "connector" : (customShapeOf(element) ?? element.type);
	return `${kind} ${editableText(scene, element.id) ?? ""} selected`;
}

/** Shortcuts that work only while the focus is in the editor, whichever part of it has the focus. */
const focusedShortcut = (key: Html.KeyPayload, { isReadOnly, keys }: EditorProps) =>
	keys === "focused" ? shortcutMessage[isReadOnly ? "viewing" : "editing"](key) : undefined;

const Surface = (h: H, model: EditorModel, scene: DrawingScene, props: EditorProps) => {
	const { camera, draft, gesture, selection } = model;
	const { canvasId, isReadOnly, keys, title } = props;
	const isPanning =
		isReadOnly || model.tool === "hand" || model.isSpaceHeld || gesture._tag === "Panning";
	const isDrawing = model.tool !== "select" && model.tool !== "hand";
	return h.div
		.ref(CanvasRegion)
		.class("sketchi-editor-surface")
		.class(isPanning && "sketchi-editor-surface--pan")
		.class(isDrawing && !isPanning && "sketchi-editor-surface--draw")
		.attrs({
			"aria-describedby": h.id("keys"),
			"aria-label": `${title} drawing`,
			id: canvasId,
			role: isReadOnly ? "group" : "application",
			tabindex: "0",
		})
		.style({ backgroundColor: backgroundOf(scene) })
		.onMount(
			AttachCanvas({
				isEdited: isEdited(withDraftKept(model)),
				isReadOnly,
				keys,
				selection,
			}),
		)
		.on("pointerdown", (payload) => Message.PressedCanvas({ pointer: pointerOf(payload) }), {
			capturePointer: true,
		})
		.on("pointermove", (payload) =>
			gesture._tag === "Idle" ? undefined : Message.MovedPointer({ pointer: pointerOf(payload) }),
		)
		.on("pointerup", (payload) => Message.ReleasedPointer({ pointer: pointerOf(payload) }))
		.on("pointercancel", ({ pointerId }) => Message.LostPointer({ id: pointerId }))
		.on("dblclick", ({ x, y }) => Message.DoublePressedCanvas({ at: { x, y } }))
		.on(
			"keydown",
			(key) => canvasKeyMessage(model, key, isReadOnly) ?? focusedShortcut(key, props),
			{ preventDefault: true },
		)
		.children(
			h.svg
				.class("sketchi-editor-svg")
				.attr("aria-hidden", "true")
				.children(
					h.g
						.attr("transform", `scale(${camera.zoom}) translate(${-camera.x} ${-camera.y})`)
						.children(
							model.viewport !== null &&
								DrawingView(
									h,
									scene,
									renamedLabel(model, scene)?.id,
									model.redraw?.leaving ?? [],
									motionIn(scene, model.redraw, EASE_MILLISECONDS),
								),
							OverlayView(h, scene, draft ? [] : selection, gesture, camera.zoom),
						),
				),
		);
};

const KEYS_HELP = {
	editing:
		"Tab moves between elements and groups. Enter renames an element or goes inside a group, and Escape goes back out. Arrow keys move, and Alt with an arrow key resizes. Delete removes.",
	viewing: "Arrow keys move the view. Plus and minus zoom.",
};

export const CanvasView = (h: H, model: EditorModel, props: EditorProps) => {
	const { isDark, isPlain, isReadOnly } = props;
	const { notice, selection } = model;
	const scene = withGesture(model.present, model.gesture);
	const canvas = h.section
		.class("sketchi-editor")
		.class(isDark && "sketchi-editor--dark")
		.attr("aria-label", "Canvas")
		.on("keydown", (key) => focusedShortcut(key, props), { preventDefault: true })
		.children(
			Surface(h, model, scene, props),
			h.p
				.class("sketchi-editor-hidden")
				.attr("id", h.id("keys"))
				.children(KEYS_HELP[isReadOnly ? "viewing" : "editing"]),
			h.p
				.class("sketchi-editor-hidden")
				.attrs({ "aria-live": "polite" })
				.children(selectionText(scene, selection)),
			RenameBox(h, model, scene, props),
			!isReadOnly && h.lazy(ToolBar, model.tool),
			!isPlain && HistoryBar(h, model, props),
			!isPlain && ZoomBar(h, model.camera.zoom),
			SelectionBar(h, model, scene),
			h.div
				.class("sketchi-editor-notices")
				.attr("role", "status")
				.children(
					notice &&
						h.p
							.key(`${notice.id}`)
							.class("sketchi-editor-notice")
							.class(notice.isProblem && "sketchi-editor-notice--problem")
							.children(notice.text),
				),
		);
	return isReadOnly
		? canvas
		: canvas
				.dropTarget({ accepts: ["Files"], dropEffect: "copy" })
				.on("drop", ({ files }) => Message.ChoseFiles({ files }));
};
