import type { CanonicalDiagram } from "@sketchi/diagrams/family-registry";
import {
	clipboardDrawing,
	excalidrawFileText,
	SceneEditor,
} from "@sketchi/editor-surface/scene-editor";
import { Component } from "effect/ui";
import { Html, HtmlCommand, HtmlSubscription } from "effect/ui/html";

import { FIRST_SAMPLE, sampleDiagram, sampleScene } from "../samples/sample-diagrams";
import { InspectorView } from "./inspector-view";
import { TopBarView } from "./top-bar-view";
import { CopyText, DownloadFile, ExpireCopy, InspectorTabs } from "./workspace-commands";
import { WorkspaceMessage } from "./workspace-messages";
import { drawingOf, isFile, nextFileId, type OpenDrawing, WorkspaceModel } from "./workspace-model";

function openedSample(diagram: CanonicalDiagram): OpenDrawing {
	const scene = sampleScene(diagram);
	return {
		isEdited: false,
		opened: scene,
		openingNotice: null,
		present: scene,
		title: diagram.title,
	};
}

export const Workspace = Html.component({
	name: "Workspace",
	model: WorkspaceModel,
	message: WorkspaceMessage,
	children: ({ model }) => ({
		editors: Component.childMany<typeof SceneEditor, WorkspaceMessage, "Changed" | "OpenedDrawing">(
			SceneEditor,
			{
				keys: Object.keys(model.drawings),
				props: (id) => {
					const { opened, openingNotice, title } = model.drawings[id]!;
					return {
						canvasId: `canvas-${id}`,
						isDark: false,
						isPlain: false,
						isReadOnly: false,
						keys: id === model.drawingId ? ("page" as const) : ("none" as const),
						followsScene: false,
						isAnimated: false,
						openingCamera: null,
						openingNotice,
						opensFiles: "hand-over" as const,
						resetLabel: isFile(id) ? "Reset file" : "Reset sample",
						scene: opened,
						title,
					};
				},
				onEmit: {
					Changed: ({ isEdited, scene }, id) =>
						WorkspaceMessage.ChangedDrawing({ id, isEdited, scene }),
					OpenedDrawing: ({ name, problems, scene }) =>
						WorkspaceMessage.OpenedFile({ name, problems, scene }),
				},
			},
		),
	}),
}).make({
	init: () => ({
		copy: null,
		drawingId: FIRST_SAMPLE.id,
		drawings: { [FIRST_SAMPLE.id]: openedSample(FIRST_SAMPLE) },
		inspectorTab: "overview",
		isInspectorOpen: false,
	}),
	update: {
		MeasuredWindow: ($, { isWide }) => $.evolve({ isInspectorOpen: isWide }),
		ChoseDrawing: ($, { id }) => {
			const { drawings } = $.model;
			const diagram = sampleDiagram(id);
			const drawing = drawings[id] ?? (diagram && openedSample(diagram));
			return drawing
				? $.set({ ...$.model, drawingId: id, drawings: { ...drawings, [id]: drawing } })
				: $.set($.model);
		},
		ChangedDrawing: ($, { id, isEdited, scene }) => {
			const { drawings } = $.model;
			const drawing = drawings[id];
			return !drawing || (drawing.present === scene && drawing.isEdited === isEdited)
				? $.set($.model)
				: $.set({
						...$.model,
						drawings: { ...drawings, [id]: { ...drawing, isEdited, present: scene } },
					});
		},
		OpenedFile: ($, { name, problems, scene }) => {
			const id = nextFileId($.model);
			const drawing = {
				isEdited: false,
				opened: scene,
				openingNotice: problems,
				present: scene,
				title: name.replace(/\.(?:excalidraw|json)$/iu, ""),
			};
			return $.set({
				...$.model,
				drawingId: id,
				drawings: { ...$.model.drawings, [id]: drawing },
				inspectorTab: $.model.inspectorTab === "document" ? "overview" : $.model.inspectorTab,
			});
		},

		ClickedCopy: ($, { target }) => {
			const { present } = drawingOf($.model);
			const text =
				target === "drawing"
					? clipboardDrawing(present, new Set()).text
					: JSON.stringify(sampleDiagram($.model.drawingId), null, 2);
			return $.run(CopyText.make({ target, text }));
		},
		FinishedCopy: ($, copy) =>
			$.evolve({ copy: { isDone: copy.isDone, target: copy.target } }).run(ExpireCopy.make()),
		ExpiredCopy: ($) => $.evolve({ copy: null }),
		ClickedDownload: ($) => {
			const { present, title } = drawingOf($.model);
			const name = isFile($.model.drawingId) ? title : $.model.drawingId;
			return $.run(
				DownloadFile.make({ name: `${name}.excalidraw`, text: excalidrawFileText(present) }),
			);
		},

		ToggledInspector: ($) => $.evolve({ isInspectorOpen: (isOpen) => !isOpen }),
		ChoseInspectorTab: ($, { tab }) =>
			$.evolve({ inspectorTab: tab }).run(
				HtmlCommand.focus(InspectorTabs[tab], () => Component.noop),
			),
	},
	view: (h, model) =>
		h.main
			.class("workspace")
			.children(
				TopBarView(h, model),
				h.div
					.class("workspace-body")
					.children(
						h.children.editors(model.drawingId),
						model.isInspectorOpen && InspectorView(h, model),
					),
			),
	subscriptions: () => [
		HtmlSubscription.onMediaQuery("(min-width: 901px)", (isWide) =>
			WorkspaceMessage.MeasuredWindow({ isWide }),
		),
	],
});
