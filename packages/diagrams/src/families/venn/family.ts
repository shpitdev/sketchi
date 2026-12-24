import { vennBuild } from "./build";
import { docs as vennFamilyDocs } from "./docs";
import * as vennFamily from "./document";
import { alwaysRenders } from "../../build/family-build-steps";
import { isStructurallyValidVennSet, renderVennDiagram } from "./render";
import { canonicalFamily, family, withoutTag } from "../../build/family-descriptor";
import { writtenParts } from "../../build/written-parts";

export const vennDiagramDescriptor = family({
	operation: "buildVennDiagram",
	path: "/api/v1/venn-diagrams/build",
	canvasRoles: { "venn-set": (_scene, node) => isStructurallyValidVennSet(node) },
	build: vennBuild,
	...canonicalFamily({
		type: "venn",
		diagram: vennFamily.VennDiagram,
		validate: vennFamily.validateVennDiagram,
		render: alwaysRenders(renderVennDiagram),
		counts: vennFamily.counts,
		validationError: vennFamily.VennValidationError,
		toSpec: withoutTag,
	}),
	docs: vennFamilyDocs,
	writtenParts: (spec) => writtenParts(spec["sets"]),
});
