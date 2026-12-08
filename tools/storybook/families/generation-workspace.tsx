import { Result } from "effect";
import { useMemo } from "react";

import {
	type CanonicalDiagram,
	renderDiagram,
	familyForType,
	validateCanonicalDiagram,
} from "@sketchi/diagrams/family-registry";
import { convertSceneToExcalidraw, validateExcalidrawScene } from "@sketchi/drawing/excalidraw";

import { DrawingEditor } from "@sketchi/editor-surface";
import { FlowchartValidationPanel } from "./flowchart-validation-panel";
import "./generation-workspace.css";

export interface GenerationWorkspaceProps {
	diagram: CanonicalDiagram;
}

export function GenerationWorkspace({ diagram }: GenerationWorkspaceProps) {
	const rendered = useMemo(() => {
		return Result.flatMap(validateCanonicalDiagram(diagram), () =>
			Result.map(renderDiagram(diagram), (scene) => {
				const realSceneValidation = validateExcalidrawScene(convertSceneToExcalidraw(scene));
				const realSceneIssueCount = realSceneValidation.issues.length;
				const realSceneMessage =
					realSceneIssueCount > 0
						? `${realSceneIssueCount} real-scene issues`
						: scene.elements.some((element) => element.type === "arrow")
							? "All arrows are bound"
							: "No real-scene issues";
				return {
					validationMessage: `Validated ${diagram.type} IR`,
					scene,
					realSceneIssueCount,
					realSceneMessage,
				};
			}),
		);
	}, [diagram]);

	return (
		<section className="sketchi-generation-workspace">
			<h1>{diagram.title}</h1>

			{Result.match(rendered, {
				onFailure: (error) => <p role="alert">{error.message}</p>,
				onSuccess: ({ validationMessage, scene, realSceneIssueCount, realSceneMessage }) => (
					<>
						<FlowchartValidationPanel
							{...familyForType(diagram.type).counts(diagram)}
							intermediateMessage={validationMessage}
							realSceneIssueCount={realSceneIssueCount}
							realSceneMessage={realSceneMessage}
						/>
						<DrawingEditor
							title={scene.title}
							revision={JSON.stringify(scene)}
							scene={convertSceneToExcalidraw(scene)}
							viewModeEnabled={true}
							zenModeEnabled={true}
						/>
					</>
				),
			})}
		</section>
	);
}
