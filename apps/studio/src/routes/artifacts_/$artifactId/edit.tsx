import { createFileRoute, Link, useBlocker } from "@tanstack/react-router";
import { useAtomValue } from "@effect/atom-react";
import { type CanvasSpec } from "@sketchi/drawing";
import {
	convertSceneToExcalidraw,
	createExcalidrawFile,
	type ExcalidrawScene,
} from "@sketchi/drawing/excalidraw";
import { withNativeArrowLabels } from "@sketchi/drawing/svg";
import { DrawingEditor } from "@sketchi/editor-surface";
import { downloadBlob } from "@sketchi/ui/lib/browser-actions";
import { AsyncResult } from "effect/reactivity";
import { useCallback, useMemo, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { IconActionBar, IconButton, IconLink } from "@/components/icon-action";
import { StudioHeader } from "@/components/studio-header";
import { artifactFileUrls, artifactReview } from "@/features/artifacts/artifact-view-client";
import { isSameDrawing } from "@/features/projects/diagram-drawing";
import { resourceError } from "@/features/projects/client";

export const Route = createFileRoute("/artifacts_/$artifactId/edit")({
	component: ArtifactEditRoute,
});

function ArtifactEditRoute() {
	const { artifactId } = Route.useParams();
	const state = useAtomValue(artifactReview(artifactId));

	if (AsyncResult.isSuccess(state))
		return <ReadyEditor key={artifactId} artifactId={artifactId} scene={state.value.scene} />;
	return (
		<EditorFrame
			artifactId={artifactId}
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

function EditorFrame({
	actions,
	artifactId,
	children,
}: {
	actions: ReactNode;
	artifactId: string;
	children: ReactNode;
}) {
	return (
		<main className="artifact-view">
			<StudioHeader className="studio-header--ruled">
				<Link className="studio-header__link" params={{ artifactId }} to="/artifacts/$artifactId">
					View
				</Link>
				<IconActionBar>{actions}</IconActionBar>
			</StudioHeader>
			<section className="artifact-view__stage">{children}</section>
		</main>
	);
}

function ReadyEditor({ artifactId, scene }: { artifactId: string; scene: CanvasSpec }) {
	const baseScene = useMemo(() => convertSceneToExcalidraw(scene), [scene]);
	const openedScene = useRef<ExcalidrawScene | undefined>(undefined);
	const latestScene = useRef<ExcalidrawScene>(baseScene);
	const [dirty, setDirty] = useState(false);
	const onSceneChange = useCallback((next: ExcalidrawScene) => {
		openedScene.current ??= next;
		latestScene.current = next;
		setDirty(!isSameDrawing(next, openedScene.current));
	}, []);
	useBlocker({
		disabled: !dirty,
		shouldBlockFn: () =>
			!window.confirm("Leave this page? Changes you haven't downloaded will be lost."),
	});
	const onDownload = (event: MouseEvent<HTMLAnchorElement>) => {
		if (!dirty) return;
		event.preventDefault();
		const file = createExcalidrawFile(withNativeArrowLabels(latestScene.current));
		downloadBlob(
			// @effect-diagnostics-next-line globalJson:off -- Synchronous native file download serializes the Excalidraw payload during the user action.
			new Blob([JSON.stringify(file, null, 2)], { type: "application/vnd.excalidraw+json" }),
			`${artifactId}.excalidraw`,
		);
	};
	const urls = artifactFileUrls(artifactId);
	return (
		<EditorFrame
			artifactId={artifactId}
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
				scene={baseScene}
				viewModeEnabled={false}
				zenModeEnabled={false}
			/>
		</EditorFrame>
	);
}
