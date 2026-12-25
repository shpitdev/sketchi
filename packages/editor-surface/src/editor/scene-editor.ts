import { Component } from "effect/ui";
import { Html, HtmlCommand, HtmlFiles, HtmlSubscription } from "effect/ui/html";

import { problemsText, readDrawing } from "../scene/opened-scene";
import { clipboardDrawing, excalidrawFileText, savedScene } from "../scene/scene-clipboard";
import { CanvasView } from "./canvas-view";
import {
	CanvasRegion,
	CopyText,
	DownloadFile,
	DownloadImage,
	ExpireNotice,
	ReadDrawingFile,
	RenameField,
} from "./editor-commands";
import { EditorMessage } from "./editor-messages";
import { EditorEvents, EditorModel, EditorProps, isEdited } from "./editor-model";
import {
	allSelected,
	atActualSize,
	copied,
	cut,
	deleted,
	doublePressed,
	dragged,
	duplicated,
	escaped,
	fittedToView,
	initialEditor,
	lost,
	magnified,
	measured,
	nudged,
	pasted,
	placedInView,
	pressed,
	redone,
	released,
	renaming,
	replacedBy,
	restored,
	scrolled,
	selecting,
	selectionConnected,
	passedFrame,
	following,
	stretched,
	undone,
	withDraftKept,
	withNotice,
	withTool,
} from "./editor-update";
import { editShortcuts } from "./keyboard";
import { pageEdits } from "./page-edits";

type Step = Component.Step<EditorModel, EditorMessage, EditorEvents>;

const focusCanvas = HtmlCommand.focus(CanvasRegion, () => Component.noop, { preventScroll: true });

/**
 * Moves to the next model, and starts what the change calls for: a timer, a field or a report.
 * A report includes the words still in the label field, so saving never misses them.
 */
function to($: Step, next: EditorModel): Step {
	const { camera, draft, notice, present, selection } = $.model;
	const shown = withDraftKept(next);
	const step = $.set(next);
	const noticed =
		next.notice && next.notice.id !== notice?.id
			? step.run(ExpireNotice.make({ id: next.notice.id, isProblem: next.notice.isProblem }))
			: step;
	const naming =
		next.draft && next.draft.id !== draft?.id
			? noticed.run(HtmlCommand.select(RenameField, () => Component.noop))
			: noticed;
	const isSame =
		next.present === present &&
		next.camera === camera &&
		next.selection === selection &&
		next.draft === draft;
	return isSame
		? naming
		: naming.emit(
				EditorEvents.Changed({
					camera: next.camera,
					isEdited: isEdited(shown),
					scene: savedScene(shown.present, shown.original),
					selection: next.selection,
				}),
			);
}

const elementCount = (count: number) => `${count} ${count === 1 ? "element" : "elements"}`;
const copiedText = (count: number) => `Copied ${elementCount(count)}. Paste into Excalidraw.`;

const fileName = (title: string) =>
	title
		.replaceAll(/[^\p{L}\p{N}]+/gu, "-")
		.replaceAll(/^-+|-+$/gu, "")
		.toLowerCase() || "drawing";

/** Edits one stored Excalidraw drawing. */
export const SceneEditor = Html.component({
	name: "SceneEditor",
	props: EditorProps,
	model: EditorModel,
	message: EditorMessage,
	events: EditorEvents,
	// Back must not pair an old canvas with the revision its host has just loaded: saving would
	// then replace the newer drawing.
	restore: false,
}).make({
	init: ($) => {
		const model = initialEditor($.props);
		const { notice } = model;
		return notice
			? $.set(model).run(ExpireNotice.make({ id: notice.id, isProblem: notice.isProblem }))
			: $.set(model);
	},
	update: {
		MeasuredCanvas: ($, { viewport }) => to($, measured($.model, viewport, $.props)),
		PassedFrame: ($, { milliseconds }) => to($, passedFrame($.model, milliseconds, $.props)),
		ReceivedScene: ($) => to($, following($.model, $.props)),
		ScrolledCanvas: ($, { by }) => to($, scrolled($.model, by)),
		ZoomedCanvas: ($, { at, factor }) => to($, magnified($.model, factor, at)),
		ClickedZoom: ($, { factor }) => to($, magnified($.model, factor)),
		ClickedActualSize: ($) => to($, atActualSize($.model)),
		ClickedFit: ($) => to($, fittedToView($.model, $.props)),

		PressedCanvas: ($, { pointer }) => to($, pressed($.model, pointer, $.props)),
		MovedPointer: ($, { pointer }) => to($, dragged($.model, pointer)),
		ReleasedPointer: ($, { pointer }) => to($, released($.model, pointer, $.props)),
		LostPointer: ($, { id }) => to($, lost($.model, id)),
		DoublePressedCanvas: ($, { at }) => to($, doublePressed($.model, at, $.props)),
		HeldSpace: ($, { isHeld }) => $.evolve({ isSpaceHeld: isHeld }),
		PressedEscape: ($) => to($, escaped($.model)),

		ChoseTool: ($, { tool }) => to($, withTool($.model, tool)).run(focusCanvas),
		PlacedShape: ($) => to($, placedInView($.model, $.props)),
		ClickedReset: ($) => to($, restored($.model)),
		ClickedUndo: ($) => to($, undone($.model)),
		ClickedRedo: ($) => to($, redone($.model)),

		SelectedAll: ($) => to($, allSelected($.model)),
		SteppedSelection: ($, { ids }) => to($, selecting($.model, ids, $.props)),
		NudgedSelection: ($, { by }) => to($, nudged($.model, by, $.props)),
		StretchedSelection: ($, { by }) => to($, stretched($.model, by)),
		DeletedSelection: ($) => to($, deleted($.model)).run(focusCanvas),
		DuplicatedSelection: ($) => to($, duplicated($.model, $.props)).run(focusCanvas),
		ConnectedSelection: ($) => to($, selectionConnected($.model)).run(focusCanvas),

		StartedRename: ($, { id }) => to($, renaming($.model, id, $.props)),
		UpdatedDraft: ($, { text }) =>
			$.model.draft ? to($, { ...$.model, draft: { ...$.model.draft, text } }) : $.set($.model),
		CommittedDraft: ($) =>
			$.model.draft ? to($, withDraftKept($.model)).run(focusCanvas) : $.set($.model),
		CancelledDraft: ($) => to($, { ...$.model, draft: null }).run(focusCanvas),

		WroteClipboard: ($, { count, isCut, text }) => {
			const next = isCut ? cut($.model, text) : copied($.model, text);
			return to($, withNotice(next, copiedText(count)));
		},
		PastedText: ($, { text }) => to($, pasted($.model, text, $.props)),
		PastedNothing: ($) =>
			to($, withNotice($.model, "Pictures can't be pasted here. Copy shapes instead.", true)),
		ClickedCopy: ($) => {
			const { present, selection } = $.model;
			const { count, text } = clipboardDrawing(present, new Set(selection));
			return $.set(copied($.model, text)).run(CopyText.make({ done: copiedText(count), text }));
		},
		SucceededCopy: ($, { text }) => to($, withNotice($.model, text)),
		FailedCopy: ($) =>
			to($, withNotice($.model, "The browser blocked the clipboard. Press Ctrl+C instead.", true)),

		ClickedOpen: ($) =>
			$.run(
				HtmlFiles.pick(({ files }) => EditorMessage.ChoseFiles({ files }), {
					accept: [".excalidraw", ".json", "application/json"],
				}),
			),
		ChoseFiles: ($, { files }) => {
			const [file] = files;
			return file ? $.run(ReadDrawingFile.make({ file })) : $.set($.model);
		},
		ReadFile: ($, { name, text }) => {
			const opened = readDrawing(text);
			if (!opened) return to($, withNotice($.model, `${name} isn't an Excalidraw drawing.`, true));
			const problems = problemsText(opened.problems) ?? null;
			if (opened.scene.elements.length === 0)
				return to($, withNotice($.model, problems ?? `${name} is empty.`, true));
			return $.props.opensFiles === "hand-over"
				? $.emit(EditorEvents.OpenedDrawing({ name, problems, scene: opened.scene }))
				: to($, replacedBy($.model, name, opened.scene, problems, $.props)).run(focusCanvas);
		},
		FailedFile: ($, { name }) => to($, withNotice($.model, `${name} could not be read.`, true)),
		ClickedDownload: ($) =>
			$.run(
				DownloadFile.make({
					name: `${fileName($.props.title)}.excalidraw`,
					text: excalidrawFileText($.model.present),
				}),
			),
		ClickedImage: ($, { format }) =>
			$.run(DownloadImage.make({ format, name: fileName($.props.title), scene: $.model.present })),
		FailedImage: ($) => to($, withNotice($.model, "The image could not be made.", true)),

		ExpiredNotice: ($, { id }) =>
			$.evolve({ notice: (notice) => (notice?.id === id ? null : notice) }),
	},
	onPropsChange: (props, previous) =>
		props.followsScene && props.scene !== previous.scene
			? EditorMessage.ReceivedScene()
			: undefined,
	view: (h, model) => CanvasView(h, model, h.props),
	subscriptions: ({ model, props }) => [
		(model.easing !== null || model.redraw !== null) &&
			model.viewport !== null &&
			HtmlSubscription.onAnimationFrame((milliseconds) =>
				EditorMessage.PassedFrame({ milliseconds }),
			),
		props.keys === "page" && !props.isReadOnly && HtmlSubscription.shortcuts(editShortcuts),
		props.keys !== "none" &&
			!props.isReadOnly &&
			pageEdits({
				canvasId: props.canvasId,
				keys: props.keys,
				scene: model.present,
				selection: model.selection,
			}),
	],
});
