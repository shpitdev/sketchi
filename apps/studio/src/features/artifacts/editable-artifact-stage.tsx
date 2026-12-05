import { type CanvasSpec } from "@sketchi/drawing";
import { Array } from "effect";
import { AsyncResult } from "effect/reactivity";
import { resourceError } from "../projects/client";
import {
	convertSceneToExcalidraw,
	createExcalidrawFile,
	type ExcalidrawScene,
} from "@sketchi/drawing/excalidraw";

import { DrawingEditor } from "@sketchi/editor-surface";
import { useCallback, useMemo, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { IconActionBar, IconButton, IconLink } from "@/components/sketch-icons";
import { StudioHeader } from "@/components/studio-header";
import { artifactRouteUrls, type ArtifactViewState } from "./artifact-view-client";

export function useEditedDrawingDownload(scene: CanvasSpec) {
	const baseScene = useMemo(() => convertSceneToExcalidraw(scene), [scene]);
	const latestScene = useRef<ExcalidrawScene>(baseScene);
	const [dirty, setDirty] = useState(false);
	const onSceneChange = useCallback(
		(next: ExcalidrawScene) => {
			latestScene.current = next;
			// Excalidraw versions content edits, not selection or viewport changes.
			// Compare cheap revision fields instead of serializing every pointer event.
			setDirty(
				next.appState.viewBackgroundColor !== baseScene.appState.viewBackgroundColor ||
					next.elements.length !== baseScene.elements.length ||
					Array.some(next.elements, (element, index) => {
						const original = baseScene.elements[index];
						return (
							!original ||
							element.id !== original.id ||
							element.version !== original.version ||
							element.versionNonce !== original.versionNonce ||
							element.isDeleted !== original.isDeleted
						);
					}),
			);
		},
		[baseScene],
	);
	const onDownload = useCallback(
		(event: MouseEvent<HTMLAnchorElement>) => {
			if (!dirty) return;
			const anchor = event.currentTarget;
			const originalHref = anchor.href;
			const file = createExcalidrawFile(latestScene.current, {
				source: window.location.origin,
			});
			const url = URL.createObjectURL(
				// @effect-diagnostics-next-line globalJson:off -- The synchronous download click serializes the native Excalidraw export before the anchor default action.
				new Blob([JSON.stringify(file, null, 2)], {
					type: "application/vnd.excalidraw+json",
				}),
			);
			anchor.href = url;
			// The anchor's default download runs before the next task. No URL survives
			// a download, and scene updates do not allocate blobs or object URLs.
			window.setTimeout(() => {
				URL.revokeObjectURL(url);
				anchor.href = originalHref;
			}, 0);
		},
		[dirty],
	);
	return { dirty, onSceneChange, onDownload };
}

interface EditableArtifactStageProps {
	artifactId: string;
	headerLinks: ReactNode;
	state: ArtifactViewState;
}

function EditorFrame({
	actions,
	children,
	headerLinks,
}: {
	actions: ReactNode;
	children: ReactNode;
	headerLinks: ReactNode;
}) {
	return (
		<main className="artifact-view">
			<StudioHeader className="studio-header--ruled">
				{headerLinks}
				<IconActionBar>{actions}</IconActionBar>
			</StudioHeader>
			<section className="artifact-view__stage">{children}</section>
		</main>
	);
}

function ReadyEditor({
	artifactId,
	headerLinks,
	scene,
}: {
	artifactId: string;
	headerLinks: ReactNode;
	scene: CanvasSpec;
}) {
	const { dirty, onSceneChange, onDownload } = useEditedDrawingDownload(scene);
	const urls = artifactRouteUrls(artifactId);
	return (
		<EditorFrame
			headerLinks={headerLinks}
			actions={
				<>
					<IconLink href={urls.scene} icon="scene" label="Scene file" />
					<IconLink
						download={`${artifactId}.excalidraw`}
						href={urls.drawing}
						onClick={onDownload}
						icon="download"
						label={dirty ? "Download changes" : "Drawing file"}
						tone={dirty ? "primary" : "default"}
					/>
				</>
			}
		>
			<DrawingEditor
				onSceneChange={onSceneChange}
				title={scene.title}
				revision={artifactId}
				scene={convertSceneToExcalidraw(scene)}
				viewModeEnabled={false}
				zenModeEnabled={false}
			/>
		</EditorFrame>
	);
}

export function EditableArtifactStage({
	artifactId,
	headerLinks,
	state,
}: EditableArtifactStageProps) {
	if (AsyncResult.isSuccess(state))
		return (
			<ReadyEditor
				key={artifactId}
				artifactId={artifactId}
				headerLinks={headerLinks}
				scene={state.value.scene}
			/>
		);
	return (
		<EditorFrame
			headerLinks={headerLinks}
			actions={<IconButton disabled icon="download" label="Drawing file" />}
		>
			<p
				className={`artifact-view__message${AsyncResult.isFailure(state) ? " artifact-view__message--error" : ""}`}
			>
				{AsyncResult.isFailure(state)
					? resourceError(state, "Artifact could not be loaded.")
					: "Loading artifact..."}
			</p>
		</EditorFrame>
	);
}
