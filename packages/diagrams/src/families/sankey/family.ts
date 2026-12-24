import { docs as sankeyFamilyDocs } from "./docs";
import * as sankeyFamily from "./document";
import { sankeyBuild } from "./build";
import { alwaysRenders } from "../../build/family-build-steps";
import { isStructurallyValidSankeyMark, renderSankeyDiagram } from "./render";
import { canonicalFamily, family, withoutTag } from "../../build/family-descriptor";
import { writtenParts } from "../../build/written-parts";

export const sankeyDescriptor = family({
	operation: "buildSankey",
	path: "/api/v1/sankey-diagrams/build",
	canvasRoles: { "sankey-mark": (_scene, node) => isStructurallyValidSankeyMark(node) },
	build: sankeyBuild,
	...canonicalFamily({
		type: "sankey",
		diagram: sankeyFamily.SankeyDiagram,
		validate: sankeyFamily.validateSankeyDiagram,
		render: alwaysRenders(renderSankeyDiagram),
		counts: sankeyFamily.counts,
		validationError: sankeyFamily.SankeyValidationError,
		toSpec: withoutTag,
	}),
	docs: sankeyFamilyDocs,
	writtenParts: (spec) => writtenParts(spec["nodes"]),
});
