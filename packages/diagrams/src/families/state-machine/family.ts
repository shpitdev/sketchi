import { Result } from "effect";
import { docs as stateMachineFamilyDocs } from "./docs";
import * as stateMachineFamily from "./document";
import { stateMachineBuild } from "./build";
import { renderStateMachineDiagram } from "./render";
import { isStructurallyValidStateMarker } from "../../graph/scene-elements";
import { canonical, documentFrom, family, withoutTag } from "../../build/family-descriptor";

export const stateMachineDescriptor = family({
	operation: "buildStateMachine",
	path: "/api/v1/state-machines/build",
	type: stateMachineFamily.stateMachineDiagramType,
	canvasRoles: { "state-marker": (_scene, node) => isStructurallyValidStateMarker(node) },
	build: stateMachineBuild,
	// Canonical State validation materializes omitted composite entries for CLI/generator callers.
	canonical: canonical(
		stateMachineFamily.StateMachineDiagram,
		stateMachineFamily.stateMachineDiagramType,
		stateMachineFamily.validateStateMachineDiagram,
		(diagram) => Result.succeed(renderStateMachineDiagram(diagram)),
		stateMachineFamily.counts,
	),
	validationError: stateMachineFamily.StateMachineValidationError,
	toDocument: documentFrom("state-machine", withoutTag<stateMachineFamily.StateMachineDiagram>),
	docs: stateMachineFamilyDocs,
	toolLabels: (spec) =>
		spec.states.flatMap((state) => {
			const label = stateMachineFamily.stateLabel(state);
			return label === undefined ? [] : [label];
		}),
});
