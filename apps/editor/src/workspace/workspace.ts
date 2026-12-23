import { Component } from "effect/ui";
import { Html, HtmlCommand, HtmlSubscription } from "effect/ui/html";

import { excalidrawClipboard, excalidrawFileText } from "../drawing/excalidraw-export";
import { sampleDiagram } from "../samples/sample-diagrams";
import { CanvasView } from "./canvas-view";
import { InspectorView } from "./inspector-view";
import { pageShortcuts } from "./keyboard";
import { TopBarView } from "./top-bar-view";
import {
	CanvasRegion,
	CopyText,
	DownloadFile,
	ExpireNotice,
	InspectorTabs,
	RenameField,
} from "./workspace-commands";
import { WorkspaceMessage } from "./workspace-messages";
import { drawingOf, WorkspaceModel } from "./workspace-model";
import {
	allSelected,
	atActualSize,
	deleted,
	doublePressed,
	dragged,
	duplicated,
	escaped,
	fittedToView,
	initialWorkspace,
	lost,
	magnified,
	measured,
	nudged,
	pasted,
	placedInView,
	pressed,
	redone,
	released,
	rememberingCopy,
	renaming,
	restored,
	scrolled,
	selecting,
	selectionConnected,
	stretched,
	undone,
	withDraftKept,
	withNotice,
	withSample,
	withTool,
} from "./workspace-update";

type Step = Component.Step<WorkspaceModel, WorkspaceMessage, never>;

const focusCanvas = HtmlCommand.focus(CanvasRegion, () => Component.noop, { preventScroll: true });

/** Moves to the next model, starting what the change calls for: a notice's timer or the label field. */
function to($: Step, next: WorkspaceModel): Step {
	const { draft, notice } = $.model;
	const step = $.set(next);
	const noticed =
		next.notice && next.notice.id !== notice?.id
			? step.run(ExpireNotice.make({ id: next.notice.id }))
			: step;
	return next.draft && next.draft.id !== draft?.id
		? noticed.run(HtmlCommand.select(RenameField, () => Component.noop))
		: noticed;
}

const elementCount = (count: number) => `${count} ${count === 1 ? "element" : "elements"}`;
const copiedText = (count: number) => `Copied ${elementCount(count)}. Paste into Excalidraw.`;

export const Workspace = Html.component({
	name: "Workspace",
	model: WorkspaceModel,
	message: WorkspaceMessage,
}).make({
	init: initialWorkspace,
	update: {
		MeasuredCanvas: ($, { isWide, viewport }) => to($, measured($.model, viewport, isWide)),
		ScrolledCanvas: ($, { by }) => to($, scrolled($.model, by)),
		ZoomedCanvas: ($, { at, factor }) => to($, magnified($.model, factor, at)),
		ClickedZoom: ($, { factor }) => to($, magnified($.model, factor)),
		ClickedActualSize: ($) => to($, atActualSize($.model)),
		ClickedFit: ($) => to($, fittedToView($.model)),

		PressedCanvas: ($, { pointer }) => to($, pressed($.model, pointer)),
		MovedPointer: ($, { pointer }) => to($, dragged($.model, pointer)),
		ReleasedPointer: ($, { pointer }) => to($, released($.model, pointer)),
		LostPointer: ($, { id }) => to($, lost($.model, id)),
		DoublePressedCanvas: ($, { at }) => to($, doublePressed($.model, at)),
		HeldSpace: ($, { isHeld }) => $.evolve({ isSpaceHeld: isHeld }),
		PressedEscape: ($) => to($, escaped($.model)),

		ChoseTool: ($, { tool }) => to($, withTool($.model, tool)).run(focusCanvas),
		PlacedShape: ($) => to($, placedInView($.model)),
		ChoseSample: ($, { id }) => to($, withSample($.model, id)),
		ClickedReset: ($) => to($, restored($.model)),
		ClickedUndo: ($) => to($, undone($.model)),
		ClickedRedo: ($) => to($, redone($.model)),

		SelectedAll: ($) => to($, allSelected($.model)),
		SteppedSelection: ($, { id }) => to($, selecting($.model, [id])),
		NudgedSelection: ($, { by }) => to($, nudged($.model, by)),
		StretchedSelection: ($, { by }) => to($, stretched($.model, by)),
		DeletedSelection: ($) => to($, deleted($.model)).run(focusCanvas),
		DuplicatedSelection: ($) => to($, duplicated($.model)).run(focusCanvas),
		ConnectedSelection: ($) => to($, selectionConnected($.model)).run(focusCanvas),

		StartedRename: ($, { id }) => to($, renaming($.model, id)),
		UpdatedDraft: ($, { text }) =>
			$.evolve({ draft: (draft) => (draft === null ? null : { ...draft, text }) }),
		CommittedDraft: ($) =>
			$.model.draft ? to($, withDraftKept($.model)).run(focusCanvas) : $.set($.model),
		CancelledDraft: ($) => $.evolve({ draft: null }).run(focusCanvas),

		WroteClipboard: ($, { count, isCut, text }) => {
			const copied = withNotice(rememberingCopy($.model, text, isCut), copiedText(count));
			return to($, isCut ? deleted(copied) : copied);
		},
		PastedText: ($, { text }) => to($, pasted($.model, text)),
		ClickedCopy: ($, { isWholeDrawing }) => {
			const model = isWholeDrawing ? { ...$.model, selection: [] } : $.model;
			const { count, text } = excalidrawClipboard(
				drawingOf(model).present,
				new Set(model.selection),
			);
			const { clipboard } = rememberingCopy(model, text, false);
			return $.evolve({ clipboard }).run(CopyText.make({ done: copiedText(count), text }));
		},
		ClickedCopyDocument: ($) =>
			$.run(
				CopyText.make({
					done: "Copied the source document.",
					text: JSON.stringify(sampleDiagram($.model.sampleId), null, 2),
				}),
			),
		SucceededCopy: ($, { text }) => to($, withNotice($.model, text)),
		FailedCopy: ($) =>
			to($, withNotice($.model, "The browser blocked the clipboard. Press Ctrl+C instead.", true)),
		ClickedDownload: ($) =>
			$.run(
				DownloadFile.make({
					name: `${$.model.sampleId}.excalidraw`,
					text: excalidrawFileText(drawingOf($.model).present),
				}),
			),

		ToggledInspector: ($) => $.evolve({ isInspectorOpen: (isOpen) => !isOpen }),
		ChoseInspectorTab: ($, { tab }) =>
			$.evolve({ inspectorTab: tab }).run(
				HtmlCommand.focus(InspectorTabs[tab], () => Component.noop),
			),
		ExpiredNotice: ($, { id }) =>
			$.evolve({ notice: (notice) => (notice?.id === id ? null : notice) }),
	},
	view: (h, model) =>
		h.main
			.class("editor")
			.children(
				TopBarView(h, model),
				h.div
					.class("editor-body")
					.children(CanvasView(h, model), model.isInspectorOpen && InspectorView(h, model)),
			),
	subscriptions: () => [HtmlSubscription.shortcuts(pageShortcuts)],
});
