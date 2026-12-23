import { constant } from "effect/Function";
import { createExcalidrawFile, type ExcalidrawScene } from "@sketchi/drawing/excalidraw";
import { withNativeArrowLabels } from "@sketchi/drawing/svg";
import { DrawingEditor } from "@sketchi/editor-surface";
import { downloadBlob } from "@sketchi/ui/lib/browser-actions";
import { RegistryContext, useAtomMount, useAtomSet, useAtomValue } from "@effect/atom-react";
import { Cause, Effect, Schema, Stream, String as Str } from "effect";
import { Atom, AsyncResult } from "effect/reactivity";
import { StudioRecordIdSchema, type StudioRecordId } from "./contracts";
import { StudioHttpFailure } from "./http-api";
import { StudioApi, projectsRuntime } from "./client";
import { useCallback, useContext, useState, type KeyboardEvent, type ReactNode } from "react";

import { IconActionBar, IconButton } from "@/components/icon-action";
import { StudioHeader } from "@/components/studio-header";

import { drawingFromScene, isSameDrawing } from "./diagram-drawing";
import { deleteDrawingDraft, discardedDrawingDraft, drawingDraft } from "./drawing-drafts";

type DrawingSaveStatus = "conflict" | "error" | "saved" | "saving" | "unsaved";

const SAVE_LABELS: Record<DrawingSaveStatus, string> = {
	conflict: "Not saved",
	error: "Save failed, retry",
	saved: "Saved",
	saving: "Saving",
	unsaved: "Save",
};

interface SavedDrawing {
	readonly revision: StudioRecordId;
	/** "opening" until the canvas reports what it opened; "none" for a draft, until it is saved. */
	readonly scene: ExcalidrawScene | "none" | "opening";
}

function saveRefusal(result: AsyncResult.AsyncResult<unknown, unknown>) {
	if (!AsyncResult.isFailure(result)) return undefined;
	const failed = Cause.squash(result.cause);
	return Schema.is(StudioHttpFailure)(failed) ? failed.body : undefined;
}

function useDrawingSession({
	diagramId,
	draft,
	drawingRevision,
}: {
	diagramId: string;
	draft: ExcalidrawScene | undefined;
	drawingRevision: StudioRecordId;
}) {
	const registry = useContext(RegistryContext);
	const [session] = useState(() => {
		const latest = Atom.make(draft);
		// Every save creates a drawing revision. The next save names it, and drafts
		// are kept per revision so one from an older revision is never applied unasked.
		const saved = Atom.make<SavedDrawing>({
			revision: drawingRevision,
			scene: draft ? "none" : "opening",
		});
		const isSaved = (scene: ExcalidrawScene, { scene: known }: SavedDrawing) =>
			typeof known === "object" && isSameDrawing(scene, known);
		const persistedDraft = drawingDraft(diagramId);
		const save = projectsRuntime
			.fn((_value: void, get) =>
				Stream.fromEffect(
					Effect.gen(function* () {
						const scene = get(latest);
						const { revision: previous } = get(saved);
						if (!scene || isSaved(scene, get(saved))) return;
						const id = yield* Schema.decodeUnknownEffect(StudioRecordIdSchema)(diagramId);
						const api = yield* StudioApi;
						const { diagram } = yield* api.projects.save({
							params: { diagramId: id },
							payload: drawingFromScene(scene),
							query: { openedRevision: previous },
						});
						const revision = diagram.drawingRevision;
						get.set(saved, { revision, scene });
						const current = get(latest);
						if (current && !isSameDrawing(current, scene))
							get.set(persistedDraft, { drawing: drawingFromScene(current), revision });
						yield* deleteDrawingDraft(diagramId, previous);
					}),
				),
			)
			.pipe(Atom.setIdleTTL(0), Atom.withServerValue(constant(AsyncResult.initial())));
		const change = Atom.writable(
			(get) => get(latest),
			(context, scene: ExcalidrawScene) => {
				const previous = context.get(latest);
				context.set(latest, scene);
				const known = context.get(saved);
				if (known.scene === "opening") {
					context.set(saved, { ...known, scene });
					return;
				}
				if (previous && isSameDrawing(previous, scene)) return;
				context.set(persistedDraft, {
					drawing:
						!context.get(save).waiting && isSaved(scene, known)
							? undefined
							: drawingFromScene(scene),
					revision: known.revision,
				});
			},
		);
		const restore = Atom.writable(
			(get) => get(latest),
			(context, scene: ExcalidrawScene) => {
				const { revision } = context.get(saved);
				context.set(latest, scene);
				context.set(saved, { revision, scene: "none" });
				context.set(persistedDraft, { drawing: drawingFromScene(scene), revision });
			},
		);
		const status = Atom.make((get): DrawingSaveStatus => {
			// Retain both content authorities through pending mutations. FnContext
			// reads do not mount atoms, and a waiting-only branch would release the
			// saved baseline before the request settles.
			const scene = get(latest);
			const known = get(saved);
			const result = get(save);
			if (result.waiting) return "saving";
			if (saveRefusal(result)?.status === 409) return "conflict";
			if (!scene || isSaved(scene, known)) return "saved";
			return AsyncResult.isFailure(result) ? "error" : "unsaved";
		});
		const refusal = Atom.make((get) => {
			const result = get(save);
			const refused = result.waiting ? undefined : saveRefusal(result);
			return get(status) === "error" && refused?.status === 400 ? refused.message : undefined;
		});
		return { change, latest, persistedDraft, refusal, restore, save, status };
	});
	useAtomMount(session.persistedDraft);
	const onSceneChange = useAtomSet(session.change);
	const restore = useAtomSet(session.restore);
	const save = useAtomSet(session.save);
	const status = useAtomValue(session.status);
	const refusal = useAtomValue(session.refusal);
	const download = useCallback(
		(fileName: string) => {
			const scene = registry.get(session.latest);
			if (!scene) return;
			const file = createExcalidrawFile(withNativeArrowLabels(scene));
			downloadBlob(
				// @effect-diagnostics-next-line globalJson:off -- Synchronous native file download serializes the Excalidraw payload during the user action.
				new Blob([JSON.stringify(file, null, 2)], { type: "application/vnd.excalidraw+json" }),
				`${fileName}.excalidraw`,
			);
		},
		[registry, session],
	);
	return {
		download,
		onSceneChange,
		refusal,
		restore,
		save: () => {
			const current = registry.get(session.status);
			if (current !== "saving" && current !== "conflict") save();
		},
		status,
	};
}

function isSaveShortcut(event: KeyboardEvent<HTMLElement>): boolean {
	return Str.toLowerCase(event.key) === "s" && (event.metaKey || event.ctrlKey) && !event.altKey;
}

export function DiagramEditor({
	diagramId,
	draft,
	drawingRevision,
	headerLinks,
	olderDraft,
	scene,
	title,
}: {
	diagramId: string;
	draft: ExcalidrawScene | undefined;
	/** The saved drawing revision this editor opened. */
	drawingRevision: StudioRecordId;
	headerLinks: ReactNode;
	/** Unsaved changes made from an older revision, offered but never applied unasked. */
	olderDraft: { readonly key: string; readonly scene: ExcalidrawScene } | undefined;
	scene: ExcalidrawScene;
	title: string;
}) {
	const { download, onSceneChange, refusal, restore, save, status } = useDrawingSession({
		diagramId,
		draft,
		drawingRevision,
	});
	const [canvas, setCanvas] = useState(() => ({ revision: diagramId, scene: draft ?? scene }));
	const [offeredDraft, setOfferedDraft] = useState(olderDraft);
	const dropOlderDraft = useAtomSet(discardedDrawingDraft);
	const settleOlderDraft = (isRestored: boolean) => {
		if (!offeredDraft) return;
		if (isRestored) {
			restore(offeredDraft.scene);
			setCanvas({ revision: `${diagramId}:restored`, scene: offeredDraft.scene });
		}
		dropOlderDraft(offeredDraft.key);
		setOfferedDraft(undefined);
	};
	return (
		<main
			className="artifact-view"
			onKeyDownCapture={(event) => {
				if (!isSaveShortcut(event)) return;
				event.preventDefault();
				save();
			}}
		>
			<StudioHeader className="studio-header--ruled">
				{headerLinks}
				<IconActionBar>
					<IconButton
						disabled={status === "saved" || status === "saving" || status === "conflict"}
						icon="save"
						label={SAVE_LABELS[status]}
						onClick={save}
						showLabel
						tone={status === "saved" || status === "conflict" ? "default" : "primary"}
					/>
					<IconButton icon="download" label="Drawing file" onClick={() => download(diagramId)} />
				</IconActionBar>
			</StudioHeader>
			{status === "conflict" ? (
				<div className="artifact-view__notice" role="alert">
					<p>
						This diagram was saved somewhere else after you opened it, so your changes were not
						saved. Reload to open that version. Your changes stay in this browser, and you can
						restore them after reloading.
					</p>
					<button
						className="artifact-view__notice-action"
						onClick={() => window.location.reload()}
						type="button"
					>
						Reload
					</button>
				</div>
			) : refusal ? (
				<div className="artifact-view__notice" role="alert">
					<p>{refusal} Your changes stay in this browser.</p>
				</div>
			) : offeredDraft ? (
				<div className="artifact-view__notice" role="status">
					<p>
						You have unsaved changes from an earlier version of this diagram. Restoring them
						replaces the canvas, and saving then overwrites the newer version.
					</p>
					<button
						className="artifact-view__notice-action"
						onClick={() => settleOlderDraft(true)}
						type="button"
					>
						Restore
					</button>
					<button
						className="artifact-view__notice-action"
						onClick={() => settleOlderDraft(false)}
						type="button"
					>
						Discard
					</button>
				</div>
			) : null}
			<section className="artifact-view__stage">
				<DrawingEditor
					onSceneChange={onSceneChange}
					revision={canvas.revision}
					scene={canvas.scene}
					title={title}
					viewModeEnabled={false}
					zenModeEnabled={false}
				/>
			</section>
		</main>
	);
}
