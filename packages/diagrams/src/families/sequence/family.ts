import { sequenceBuild } from "./build";
import * as sequenceFamily from "./document";
import { docs as sequenceFamilyDocs } from "./docs";
import { alwaysRenders } from "../../build/family-build-steps";
import {
	isStructurallyValidSequenceActivation,
	isStructurallyValidSequenceLifeline,
	renderSequenceDiagram,
} from "./render";
import { sequenceCoverage } from "./coverage";
import { canonicalFamily, coverage, family, withoutTag } from "../../build/family-descriptor";
import { writtenParts } from "../../build/written-parts";

export const sequenceDiagramDescriptor = family({
	operation: "buildSequenceDiagram",
	path: "/api/v1/sequences/build",
	canvasRoles: {
		"sequence-lifeline": isStructurallyValidSequenceLifeline,
		"sequence-activation": isStructurallyValidSequenceActivation,
	},
	build: sequenceBuild,
	...canonicalFamily({
		type: "sequence",
		diagram: sequenceFamily.SequenceDiagram,
		validate: sequenceFamily.validateSequenceDiagram,
		render: alwaysRenders(renderSequenceDiagram),
		counts: sequenceFamily.counts,
		validationError: sequenceFamily.SequenceValidationError,
		toSpec: withoutTag,
	}),
	coverage: coverage(sequenceFamily.sequenceDiagramType, sequenceCoverage),
	docs: sequenceFamilyDocs,
	writtenParts: (spec) => writtenParts(spec["participants"]),
});
