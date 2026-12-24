import { docs as classFamilyDocs } from "./docs";
import { ClassDiagram, classDiagramType } from "./document/class-schemas";
import { ClassValidationError, validateClassDiagram } from "./document/validation";
import { counts as classCounts } from "./document/diagram-counts";
import { classBuild } from "./build";
import { isStructurallyValidClassBox, renderClassDiagram } from "./render";
import { classCoverage } from "./coverage";
import { canonicalFamily, coverage, family, withoutTag } from "../../build/family-descriptor";
import { writtenParts } from "../../build/written-parts";

export const classDiagramDescriptor = family({
	operation: "buildClassDiagram",
	path: "/api/v1/class-diagrams/build",
	canvasRoles: { "class-box": (_scene, node) => isStructurallyValidClassBox(node) },
	build: classBuild,
	...canonicalFamily({
		type: "class",
		diagram: ClassDiagram,
		validate: validateClassDiagram,
		render: renderClassDiagram,
		counts: classCounts,
		validationError: ClassValidationError,
		toSpec: withoutTag,
	}),
	coverage: coverage(classDiagramType, classCoverage),
	docs: classFamilyDocs,
	writtenParts: (spec) => writtenParts(spec["classes"]),
});
