import { docs as quadrantFamilyDocs } from "./docs";
import * as quadrantFamily from "./document";
import { quadrantBuild } from "./build";
import { isStructurallyValidQuadrantMark, renderQuadrantDiagram } from "./render";
import { canonicalFamily, family, withoutTag } from "../../build/family-descriptor";

export const quadrantChartDescriptor = family({
	operation: "buildQuadrantChart",
	path: "/api/v1/quadrant-charts/build",
	canvasRoles: { "quadrant-mark": (_scene, node) => isStructurallyValidQuadrantMark(node) },
	build: quadrantBuild,
	...canonicalFamily({
		type: "quadrant",
		diagram: quadrantFamily.QuadrantDiagram,
		validate: quadrantFamily.validateQuadrantDiagram,
		render: renderQuadrantDiagram,
		counts: quadrantFamily.counts,
		validationError: quadrantFamily.QuadrantValidationError,
		toSpec: withoutTag,
	}),
	docs: quadrantFamilyDocs,
	toolLabels: (spec) => spec.points.map((point) => point.label),
});
