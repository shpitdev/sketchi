import { convertSceneToExcalidraw } from "@sketchi/drawing/excalidraw";
import {
	type CanonicalDiagram,
	familyForType,
	parseCanonicalDiagram,
	renderDiagram,
} from "@sketchi/diagrams/family-registry";
import { flowchartFixture } from "@sketchi/diagrams/families/flowchart/document/sample-flowchart";
import { pharmaBatchDispositionFlowchart } from "@sketchi/diagrams/families/flowchart/fixtures";
import { useAtomSet, useAtomValue } from "@effect/atom-react";
import { Effect, Result } from "effect";
import { AsyncResult, Atom } from "effect/reactivity";

import { mindmapFixture } from "@sketchi/diagrams/families/mindmap/sample-mindmap";

import { DrawingEditor } from "@sketchi/editor-surface";
import { copyText } from "@sketchi/ui/lib/browser-actions";
import { useMemo, useState } from "react";

import { DiagramInspector } from "./diagram-inspector";
import { type DiagramOption, DiagramSwitcher } from "./diagram-switcher";
import { WorkspaceTopBar, type WorkspaceStatus } from "./workspace-top-bar";

type CopyState = "copied" | "error" | "idle";

const copyDocument = Atom.fn((input: { readonly diagramId: string; readonly json: string }) =>
	Effect.tryPromise(() => copyText(input.json)).pipe(
		Effect.as({ diagramId: input.diagramId, state: "copied" as const }),
		Effect.orElseSucceed(() => ({ diagramId: input.diagramId, state: "error" as const })),
	),
).pipe(Atom.setIdleTTL(0));

const diagrams: readonly CanonicalDiagram[] = [
	pharmaBatchDispositionFlowchart,
	flowchartFixture,
	mindmapFixture,
];

export function ExcalidrawWorkspace() {
	const [selectedId, setSelectedId] = useState(diagrams[0]?.id ?? "");
	const copyFeedback = AsyncResult.getOrElse(useAtomValue(copyDocument), () => undefined);
	const copy = useAtomSet(copyDocument);

	const active = diagrams.find((item) => item.id === selectedId) ?? diagrams[0];
	// Copy feedback belongs to the diagram it was produced for, so switching
	// diagrams reads as idle without resetting state after render.
	const copyState: CopyState =
		copyFeedback && copyFeedback.diagramId === active?.id ? copyFeedback.state : "idle";

	const rendered = useMemo(() => {
		if (!active) return Result.succeed(null);
		return parseCanonicalDiagram(active).pipe(
			Result.flatMap(renderDiagram),
			Result.map(convertSceneToExcalidraw),
		);
	}, [active]);
	const scene = Result.getOrElse(rendered, () => null);

	const options: DiagramOption[] = diagrams.map((item) => ({
		...familyForType(item.type).counts(item),
		id: item.id,
		title: item.title,
		type: item.type,
	}));

	const status: WorkspaceStatus = Result.isFailure(rendered) ? "error" : "ready";

	const documentJson = useMemo(() => (active ? JSON.stringify(active, null, 2) : ""), [active]);

	const sceneJson = useMemo(() => (scene ? JSON.stringify(scene, null, 2) : ""), [scene]);

	const sceneDownloadHref = sceneJson
		? `data:application/json;charset=utf-8,${encodeURIComponent(sceneJson)}`
		: undefined;

	return (
		<div className="sketchi-excalidraw-app">
			<WorkspaceTopBar
				actions={
					active && sceneDownloadHref ? (
						<>
							<a className="workspace-action" href="#workspace-canvas">
								Canvas
							</a>
							<button
								className="workspace-action"
								onClick={() => active && copy({ diagramId: active.id, json: documentJson })}
								type="button"
							>
								{copyState === "copied"
									? "Copied"
									: copyState === "error"
										? "Copy failed"
										: "Copy document"}
							</button>
							<a
								className="workspace-action workspace-action--primary"
								download={`${active.id}.excalidraw.json`}
								href={sceneDownloadHref}
							>
								Download scene
							</a>
						</>
					) : null
				}
				diagramType={active?.type}
				status={status}
				title={active?.title ?? "No diagram"}
			/>

			<div className="sketchi-excalidraw-app__body">
				<aside className="sketchi-excalidraw-app__sidebar">
					<DiagramSwitcher
						activeId={active?.id ?? ""}
						diagrams={options}
						onSelect={setSelectedId}
					/>
					{active && scene ? <DiagramInspector diagram={active} scene={scene} /> : null}
				</aside>

				<section
					aria-label="Workspace canvas"
					className="sketchi-excalidraw-app__canvas"
					id="workspace-canvas"
				>
					{Result.isFailure(rendered) ? (
						<div className="workspace-state" role="alert">
							<h2 className="workspace-state__title">Scene unavailable</h2>
							<p className="workspace-state__body">{rendered.failure.message}</p>
						</div>
					) : active && scene ? (
						<DrawingEditor
							revision={active.id}
							scene={scene}
							title={`${active.title} canvas`}
							viewModeEnabled={false}
							zenModeEnabled={false}
						/>
					) : null}
				</section>
			</div>
		</div>
	);
}
