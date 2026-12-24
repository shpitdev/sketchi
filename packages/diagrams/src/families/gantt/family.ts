import { docs as ganttFamilyDocs } from "./docs";
import * as ganttFamily from "./document";
import { ganttBuild } from "./build";
import { alwaysRenders } from "../../build/family-build-steps";
import { isStructurallyValidGanttMark, renderGanttDiagram } from "./render";
import { canonicalFamily, family, withoutTag } from "../../build/family-descriptor";
import { writtenParts } from "../../build/written-parts";

export const ganttDescriptor = family({
	operation: "buildGantt",
	path: "/api/v1/gantts/build",
	canvasRoles: { "gantt-mark": (_scene, node) => isStructurallyValidGanttMark(node) },
	build: ganttBuild,
	...canonicalFamily({
		type: "gantt",
		diagram: ganttFamily.GanttDiagram,
		validate: ganttFamily.validateGanttDiagram,
		render: alwaysRenders(renderGanttDiagram),
		counts: ganttFamily.counts,
		validationError: ganttFamily.GanttValidationError,
		toSpec: withoutTag,
	}),
	docs: ganttFamilyDocs,
	writtenParts: (spec) => writtenParts(spec["tasks"]),
});
