import {
	buildDiagramGenerationMessages,
	type DiagramGenerationMessages,
	type DiagramGenerationPrompt,
} from "@sketchi/diagram-generation/generation-prompt";

import type { DiagramScenario } from "./diagram-scenarios";

type ScenarioPromptParts = DiagramGenerationMessages;

export function toDiagramGenerationPrompt(scenario: DiagramScenario): DiagramGenerationPrompt {
	const logos = "logos" in scenario ? scenario.logos : [];
	return {
		id: scenario.id,
		...(logos.length > 0 ? { logos } : {}),
		request: scenario.prompt,
		requestedType: scenario.diagramType,
	};
}

function buildScenarioPromptParts(scenario: DiagramScenario): ScenarioPromptParts {
	return buildDiagramGenerationMessages(toDiagramGenerationPrompt(scenario));
}

export function buildScenarioPrompt(scenario: DiagramScenario): string {
	const parts = buildScenarioPromptParts(scenario);

	return ["System message:", parts.system, "", "User message:", parts.user].join("\n");
}
