import { ExcalidrawScene } from "@sketchi/drawing/excalidraw";
import { Array as Arr, Effect, Schema, String as Str } from "effect";
import { Command, Component, UiSchema } from "effect/ui";
import { Html, HtmlSubscription } from "effect/ui/html";

import { PageRoute } from "@/app/page-route";
import { DrawingCanvas } from "@/components/lazy-drawing-canvas";
import { IconButton, LabelledIconButton } from "@/components/icon-action";
import { HeaderLink, StudioHeader } from "@/components/studio-header";
import { StudioApi } from "./api-clients";
import { StudioDrawing, StudioRecordIdSchema } from "./contracts";
import { drawingFromScene, EditableDrawing, isSameDrawing } from "./diagram-drawing";
import { DownloadDrawing } from "./download-drawing";
import { deleteDraft, draftKey, writeDraft } from "./drawing-drafts";
import { StudioHttpFailure } from "./http-api";

const SaveProgress = UiSchema.TaggedEnum({
	Idle: {},
	Saving: { sent: ExcalidrawScene },
	Failed: {
		/** What the server said was wrong with the drawing, if it was that. */
		refusal: Schema.NullOr(Schema.String),
	},
	/** Someone saved this diagram after it was opened here. */
	Conflicted: {},
});

const DiagramEditorModel = Schema.Struct({
	/** What the canvas opened with. A new key opens it again. */
	canvas: Schema.Struct({ drawing: ExcalidrawScene, key: Schema.String }),
	/** The drawing on the canvas, once there is one to save. */
	latest: Schema.NullOr(ExcalidrawScene),
	offeredDraft: EditableDrawing.fields.olderDraft,
	progress: SaveProgress,
	/**
	 * Every save makes a revision. The next save names it, and drafts are kept per revision so one
	 * from an older revision is never applied unasked.
	 */
	saved: Schema.Struct({
		/** "opening" until the canvas reports what it opened; "none" for a draft, until it is saved. */
		drawing: Schema.Union([ExcalidrawScene, Schema.Literals(["none", "opening"])]),
		revision: StudioRecordIdSchema,
	}),
});
type DiagramEditorModel = typeof DiagramEditorModel.Type;

export const DiagramEditorMessage = UiSchema.TaggedEnum({
	ChangedDrawing: { drawing: ExcalidrawScene },
	ClickedDiscard: {},
	ClickedDownload: {},
	ClickedReload: {},
	ClickedRestore: {},
	FailedSave: { refusal: Schema.NullOr(Schema.String) },
	FoundConflict: {},
	RequestedSave: {},
	SucceededSave: { revision: StudioRecordIdSchema },
});

/** Writes one draft, or drops it when there is no drawing. */
export class KeepDraft extends Command.Service<KeepDraft>()("studio/KeepDraft", {
	args: { drawing: Schema.NullOr(StudioDrawing), key: Schema.String },
	// A later run for the same draft waits until the one before it has let go of the database.
	group: ["key"],
	mode: "switch",
}) {
	static readonly layer = this.toLayer(({ drawing, key }) =>
		// Leaving the page must not cut a write short.
		Effect.uninterruptible(drawing ? writeDraft(key, drawing) : deleteDraft(key)),
	);
}

export class SaveDrawing extends Command.Service<SaveDrawing>()("studio/SaveDrawing", {
	args: {
		diagramId: StudioRecordIdSchema,
		drawing: StudioDrawing,
		openedRevision: StudioRecordIdSchema,
	},
	success: DiagramEditorMessage,
}) {
	static readonly layer = this.toLayer(
		Effect.map(StudioApi, (api) =>
			Effect.fn("Studio.diagram.save")(
				({ diagramId, drawing, openedRevision }) =>
					api.projects.save({
						params: { diagramId },
						payload: drawing,
						query: { openedRevision },
					}),
				Effect.match({
					onFailure: (error) => {
						const answer = Schema.is(StudioHttpFailure)(error) ? error.body : undefined;
						if (answer?.status === 409) return DiagramEditorMessage.FoundConflict();
						const refusal = answer?.status === 400 ? answer.message : null;
						return DiagramEditorMessage.FailedSave({ refusal });
					},
					onSuccess: ({ diagram }) =>
						DiagramEditorMessage.SucceededSave({ revision: diagram.drawingRevision }),
				}),
			),
		),
	);
}

const ReloadPage = Command.make("ReloadPage", {}, () =>
	Effect.as(
		Effect.sync(() => location.reload()),
		Component.noop,
	),
);

const SAVE_LABELS = {
	conflict: "Not saved",
	error: "Save failed, retry",
	saved: "Saved",
	saving: "Saving",
	unsaved: "Save",
} as const;

const isSaved = (drawing: ExcalidrawScene, saved: DiagramEditorModel["saved"]) =>
	typeof saved.drawing === "object" && isSameDrawing(drawing, saved.drawing);

function saveStatus({ latest, progress, saved }: DiagramEditorModel): keyof typeof SAVE_LABELS {
	if (progress._tag === "Saving") return "saving";
	if (progress._tag === "Conflicted") return "conflict";
	if (latest === null || isSaved(latest, saved)) return "saved";
	return progress._tag === "Failed" ? "error" : "unsaved";
}

/** Edits a saved diagram. What is not saved yet stays in this browser. */
export const DiagramEditor = Html.component({
	name: "DiagramEditor",
	props: EditableDrawing,
	model: DiagramEditorModel,
	message: DiagramEditorMessage,
}).make({
	init: ({ props: { diagramId, draft, drawing, drawingRevision, olderDraft } }) => ({
		canvas: { drawing: draft ?? drawing, key: diagramId },
		latest: draft,
		offeredDraft: olderDraft,
		progress: SaveProgress.Idle(),
		saved: { drawing: draft ? "none" : "opening", revision: drawingRevision },
	}),
	update: {
		ChangedDrawing: ($, { drawing }) => {
			const { latest, progress, saved } = $.model;
			const { revision } = saved;
			if (saved.drawing === "opening")
				return $.evolve({ latest: drawing, saved: { drawing, revision } });
			const changed = $.evolve({ latest: drawing });
			if (latest && isSameDrawing(latest, drawing)) return changed;
			const isUndone = progress._tag !== "Saving" && isSaved(drawing, saved);
			return changed.run(
				KeepDraft.make({
					drawing: isUndone ? null : drawingFromScene(drawing),
					key: draftKey($.props.diagramId, revision),
				}),
			);
		},
		RequestedSave: ($) => {
			const { latest, saved } = $.model;
			const status = saveStatus($.model);
			if (latest === null || (status !== "unsaved" && status !== "error")) return $.model;
			return $.evolve({ progress: SaveProgress.Saving({ sent: latest }) }).run(
				SaveDrawing.make({
					diagramId: $.props.diagramId,
					drawing: drawingFromScene(latest),
					openedRevision: saved.revision,
				}),
			);
		},
		SucceededSave: ($, { revision }) => {
			const { latest, progress, saved } = $.model;
			if (progress._tag !== "Saving") return $.model;
			const { diagramId } = $.props;
			const done = $.evolve({
				progress: SaveProgress.Idle(),
				saved: { drawing: progress.sent, revision },
			});
			const dropCoveredDraft = KeepDraft.make({
				drawing: null,
				key: draftKey(diagramId, saved.revision),
			});
			// An edit made while saving belongs to the revision the save has just made.
			return latest && !isSameDrawing(latest, progress.sent)
				? done
						.run(
							KeepDraft.make({
								drawing: drawingFromScene(latest),
								key: draftKey(diagramId, revision),
							}),
						)
						.run(dropCoveredDraft)
				: done.run(dropCoveredDraft);
		},
		FailedSave: ($, { refusal }) => $.evolve({ progress: SaveProgress.Failed({ refusal }) }),
		FoundConflict: ($) => $.evolve({ progress: SaveProgress.Conflicted() }),
		ClickedReload: ($) => $.run(ReloadPage.make()),
		ClickedDownload: ($) => {
			const { latest } = $.model;
			return latest
				? $.run(DownloadDrawing.make({ drawing: latest, name: $.props.diagramId }))
				: $.model;
		},
		ClickedRestore: ($) => {
			const { offeredDraft, saved } = $.model;
			if (!offeredDraft) return $.model;
			const { drawing, key } = offeredDraft;
			const { revision } = saved;
			return $.evolve({
				canvas: { drawing, key: "restored" },
				latest: drawing,
				offeredDraft: null,
				saved: { drawing: "none", revision },
			})
				.run(
					KeepDraft.make({
						drawing: drawingFromScene(drawing),
						key: draftKey($.props.diagramId, revision),
					}),
				)
				.run(KeepDraft.make({ drawing: null, key }));
		},
		ClickedDiscard: ($) => {
			const { offeredDraft } = $.model;
			return offeredDraft
				? $.evolve({ offeredDraft: null }).run(
						KeepDraft.make({ drawing: null, key: offeredDraft.key }),
					)
				: $.model;
		},
	},
	subscriptions: () => [
		HtmlSubscription.onDocument(
			"keydown",
			({ alt, ctrl, key, meta }) =>
				Str.toLowerCase(key) === "s" && (ctrl || meta) && !alt
					? DiagramEditorMessage.RequestedSave()
					: undefined,
			{ preventDefault: true },
		),
	],
	view: (h, model) => {
		const { diagramId, projectId, title } = h.props;
		const { canvas, offeredDraft, progress } = model;
		const status = saveStatus(model);
		const canSave = status === "unsaved" || status === "error";
		const refusal = status === "error" && progress._tag === "Failed" ? progress.refusal : null;
		return h.main.class("artifact-view").children(
			StudioHeader(h, {
				isRuled: true,
				route: [
					HeaderLink(h, PageRoute.Diagram.href({ params: { diagramId } }), "View"),
					HeaderLink(h, PageRoute.Project.href({ params: { projectId } }), "Project"),
					h.div.class("studio__icon-bar").children(
						LabelledIconButton(h, {
							icon: "save",
							isPrimary: status !== "saved" && status !== "conflict",
							label: SAVE_LABELS[status],
						})
							.disabled(!canSave)
							.on("click", DiagramEditorMessage.RequestedSave()),
						IconButton(h, { icon: "download", label: "Drawing file" }).on(
							"click",
							DiagramEditorMessage.ClickedDownload(),
						),
					),
				],
			}),
			status === "conflict"
				? EditorNotice(h, {
						actions: [["Reload", DiagramEditorMessage.ClickedReload()]],
						role: "alert",
						text: "This diagram was saved somewhere else after you opened it, so your changes were not saved. Reload to open that version. Your changes stay in this browser, and you can restore them after reloading.",
					})
				: refusal !== null
					? EditorNotice(h, {
							actions: [],
							role: "alert",
							text: `${refusal} Your changes stay in this browser.`,
						})
					: offeredDraft &&
						EditorNotice(h, {
							actions: [
								["Restore", DiagramEditorMessage.ClickedRestore()],
								["Discard", DiagramEditorMessage.ClickedDiscard()],
							],
							role: "status",
							text: "You have unsaved changes from an earlier version of this diagram. Restoring them replaces the canvas, and saving then overwrites the newer version.",
						}),
			h.section.class("artifact-view__stage").children(
				DrawingCanvas(h, {
					drawing: canvas.drawing,
					isReadOnly: false,
					key: canvas.key,
					onChanged: (drawing) => DiagramEditorMessage.ChangedDrawing({ drawing }),
					title,
				}),
			),
		);
	},
});

const EditorNotice = <M>(
	h: Html.H<M>,
	{
		actions,
		role,
		text,
	}: {
		readonly actions: readonly (readonly [label: string, message: M])[];
		readonly role: "alert" | "status";
		readonly text: string;
	},
) =>
	h.div
		.class("artifact-view__notice")
		.attr("role", role)
		.children(
			h.p(text),
			Arr.map(actions, ([label, message]) =>
				h.button
					.class("artifact-view__notice-action")
					.attr("type", "button")
					.on("click", message)
					.children(label),
			),
		);
