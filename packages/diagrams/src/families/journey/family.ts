import { docs as journeyFamilyDocs } from "./docs";
import * as journeyFamily from "./document";
import { journeyBuild } from "./build";
import { alwaysRenders } from "../../build/family-build-steps";
import { isStructurallyValidJourneyMark, renderJourneyDiagram } from "./render";
import { canonicalFamily, family, withoutTag } from "../../build/family-descriptor";

export const journeyMapDescriptor = family({
	operation: "buildJourneyMap",
	path: "/api/v1/journey-maps/build",
	canvasRoles: { "journey-mark": (_scene, node) => isStructurallyValidJourneyMark(node) },
	build: journeyBuild,
	...canonicalFamily({
		type: "journey",
		diagram: journeyFamily.JourneyDiagram,
		validate: journeyFamily.validateJourneyDiagram,
		render: alwaysRenders(renderJourneyDiagram),
		counts: journeyFamily.counts,
		validationError: journeyFamily.JourneyValidationError,
		toSpec: withoutTag,
	}),
	docs: journeyFamilyDocs,
	toolLabels: (spec) => spec.stages.flatMap((stage) => stage.steps.map((step) => step.label)),
});
