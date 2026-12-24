import { docs as chartFamilyDocs } from "./docs";
import * as chartFamily from "./document";
import { chartBuild } from "./build";
import { alwaysRenders } from "../../build/family-build-steps";
import { isStructurallyValidChartMark, renderChartDiagram } from "./render/render-chart";
import { canonicalFamily, family, withoutTag } from "../../build/family-descriptor";
import { writtenParts } from "../../build/written-parts";

export const chartDescriptor = family({
	operation: "buildChart",
	path: "/api/v1/charts/build",
	canvasRoles: { "chart-mark": (_scene, node) => isStructurallyValidChartMark(node) },
	build: chartBuild,
	...canonicalFamily({
		type: "chart",
		diagram: chartFamily.ChartDiagram,
		validate: chartFamily.validateChartDiagram,
		render: alwaysRenders(renderChartDiagram),
		counts: chartFamily.counts,
		validationError: chartFamily.ChartValidationError,
		toSpec: withoutTag,
	}),
	docs: chartFamilyDocs,
	writtenParts: (spec) => writtenParts(spec["categories"]),
});
