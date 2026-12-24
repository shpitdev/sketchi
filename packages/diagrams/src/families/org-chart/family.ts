import { docs as orgChartFamilyDocs } from "./docs";
import * as orgChartFamily from "./document";
import { renderOrgChartDiagram } from "./render";
import { orgChartBuild } from "./build";
import { alwaysRenders } from "../../build/family-build-steps";
import { canonicalFamily, family, withoutTag } from "../../build/family-descriptor";
import { writtenParts } from "../../build/written-parts";

export const orgChartDescriptor = family({
	operation: "buildOrgChart",
	path: "/api/v1/org-charts/build",
	build: orgChartBuild,
	...canonicalFamily({
		type: "org-chart",
		diagram: orgChartFamily.OrgChartDiagram,
		validate: orgChartFamily.validateOrgChartDiagram,
		render: alwaysRenders(renderOrgChartDiagram),
		counts: orgChartFamily.counts,
		validationError: orgChartFamily.OrgChartValidationError,
		toSpec: withoutTag,
	}),
	docs: orgChartFamilyDocs,
	writtenParts: (spec) => writtenParts(spec["people"]),
});
