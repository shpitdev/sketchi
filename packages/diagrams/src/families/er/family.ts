import { docs as erFamilyDocs } from "./docs";
import * as erFamily from "./document";
import { erBuild } from "./build";
import { alwaysRenders } from "../../build/family-build-steps";
import {
	isStructurallyValidErOptional,
	isStructurallyValidErTable,
	renderErDiagram,
} from "./render";
import { erCoverage } from "./coverage";
import { canonicalFamily, coverage, family, withoutTag } from "../../build/family-descriptor";
import { writtenParts } from "../../build/written-parts";

export const erDiagramDescriptor = family({
	operation: "buildErDiagram",
	path: "/api/v1/er-diagrams/build",
	canvasRoles: {
		"er-table": (_scene, node) => isStructurallyValidErTable(node),
		"er-optional": (_scene, node) => isStructurallyValidErOptional(node),
	},
	build: erBuild,
	...canonicalFamily({
		type: "er",
		diagram: erFamily.ErDiagram,
		validate: erFamily.validateErDiagram,
		render: alwaysRenders(renderErDiagram),
		counts: erFamily.counts,
		validationError: erFamily.ErValidationError,
		toSpec: withoutTag,
	}),
	coverage: coverage(erFamily.erDiagramType, erCoverage),
	docs: erFamilyDocs,
	writtenParts: (spec) => writtenParts(spec["entities"]),
});
