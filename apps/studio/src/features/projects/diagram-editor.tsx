import { constant } from "effect/Function";
import { createExcalidrawFile, type ExcalidrawScene } from "@sketchi/drawing/excalidraw";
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

import { drawingFromScene, drawingSignature } from "./diagram-drawing";
import { deleteDrawingDraft, discardedDrawingDraft, drawingDraft } from "./drawing-drafts";

type DrawingSaveStatus = "conflict" | "error" | "saved" | "saving" | "unsaved";

interface LatestScene {
	readonly scene: ExcalidrawScene;
	readonly signature: string;
}

const SAVE_LABELS: Record<DrawingSaveStatus, string> = {
	conflict: "Not saved",
	error: "Save failed, retry",
	saved: "Saved",
	saving: "Saving",
	unsaved: "Save",
};

function isSaveConflict(result: AsyncResult.AsyncResult<unknown, unknown>): boolean {
	if (!AsyncResult.isFailure(result)) return false;
	const failed = Cause.squash(result.cause);
	return Schema.is(StudioHttpFailure)(failed) && failed.body.status === 409;
}

function useDrawingSession({
	diagramId,
	draft,
	drawingRevision,
}: {
	diagramId: string;
	draft: ExcalidrawScene | undefined;
	drawingRevision: StudioRecordId | undefined;
}) {
	const registry = useContext(RegistryContext);
	const [session] = useState(() => {
		// Excalidraw edits its elements in place and hands the same objects to every
		// change, so a held scene always reads as current. Each scene keeps the
		// signature it had when it arrived.
		const latest = Atom.make<LatestScene | undefined>(
			draft && { scene: draft, signature: drawingSignature(draft) },
		);
		const savedSignature = Atom.make<string | null>(draft ? "" : null);
		// Every save creates a drawing revision. The next save names it, and drafts
		// are kept per revision so one from an older revision is never applied unasked.
		const openedRevision = Atom.make(drawingRevision);
		const persistedDraft = drawingDraft(diagramId);
		const save = projectsRuntime
			.fn((_value: void, get) =>
				Stream.fromEffect(
					Effect.gen(function* () {
						const scene = get(latest);
						if (!scene) return;
						const { signature } = scene;
						if (signature === get(savedSignature)) return;
						const id = yield* Schema.decodeUnknownEffect(StudioRecordIdSchema)(diagramId);
						const api = yield* StudioApi;
						const previous = get(openedRevision);
						const saved = yield* api.projects.save({
							params: { diagramId: id },
							payload: drawingFromScene(scene.scene),
							query: previous === undefined ? {} : { openedRevision: previous },
						});
						const revision = saved.diagram.drawingRevision;
						get.set(openedRevision, revision);
						get.set(savedSignature, signature);
						const current = get(latest);
						if (current && current.signature !== signature)
							get.set(persistedDraft, { drawing: drawingFromScene(current.scene), revision });
						yield* deleteDrawingDraft(diagramId, previous);
					}),
				),
			)
			.pipe(Atom.setIdleTTL(0), Atom.withServerValue(constant(AsyncResult.initial())));
		const change = Atom.writable(
			(get) => get(latest),
			(context, scene: ExcalidrawScene) => {
				const previous = context.get(latest);
				const signature = drawingSignature(scene);
				context.set(latest, { scene, signature });
				if (context.get(savedSignature) === null) {
					context.set(savedSignature, signature);
					return;
				}
				if (previous?.signature === signature) return;
				context.set(persistedDraft, {
					drawing:
						!context.get(save).waiting && signature === context.get(savedSignature)
							? undefined
							: drawingFromScene(scene),
					revision: context.get(openedRevision),
				});
			},
		);
		const status = Atom.make((get): DrawingSaveStatus => {
			// Retain both content authorities through pending mutations. FnContext
			// reads do not mount atoms, and a waiting-only branch would release the
			// saved baseline before the request settles.
			const scene = get(latest);
			const persisted = get(savedSignature);
			const result = get(save);
			if (result.waiting) return "saving";
			if (isSaveConflict(result)) return "conflict";
			if (!scene || scene.signature === persisted) return "saved";
			return AsyncResult.isFailure(result) ? "error" : "unsaved";
		});
		return { latest, persistedDraft, save, change, status };
	});
	useAtomMount(session.persistedDraft);
	const onSceneChange = useAtomSet(session.change);
	const save = useAtomSet(session.save);
	const status = useAtomValue(session.status);
	const download = useCallback(
		(fileName: string) => {
			const scene = registry.get(session.latest)?.scene;
			if (!scene) return;
			const file = createExcalidrawFile(scene, { source: window.location.origin });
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
	drawingRevision: StudioRecordId | undefined;
	headerLinks: ReactNode;
	/** Unsaved changes made from an older revision, offered but never applied unasked. */
	olderDraft: { readonly key: string; readonly scene: ExcalidrawScene } | undefined;
	scene: ExcalidrawScene;
	title: string;
}) {
	const { download, onSceneChange, save, status } = useDrawingSession({
		diagramId,
		draft,
		drawingRevision,
	});
	const [canvas, setCanvas] = useState(() => ({ revision: diagramId, scene: draft ?? scene }));
	const [offeredDraft, setOfferedDraft] = useState(olderDraft);
	const dropOlderDraft = useAtomSet(discardedDrawingDraft);
	const settleOlderDraft = (restore: boolean) => {
		if (!offeredDraft) return;
		if (restore) setCanvas({ revision: `${diagramId}:restored`, scene: offeredDraft.scene });
		dropOlderDraft(offeredDraft.key);
		setOfferedDraft(undefined);
	};
	return (
		<main
			className="artifact-view"
			onKeyDownCapture={(event) => {
				if (!isSaveShortcut(event)) return;
				event.preventDefault();
				event.stopPropagation();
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
