import { Result } from "effect";
import { flowchartBuild } from "./build";
import {
	counts as flowchartCounts,
	FlowchartDiagram,
	flowchartDiagramType,
} from "./document/diagram-schemas";
import { FlowchartValidationError, validateFlowchartDiagram } from "./document/diagram-validation";
import { flowchartDocumentFromDiagram } from "./document/document-from-diagram";
import { docs as flowchartFamilyDocs } from "./docs";
import { renderFlowchartDiagram } from "./render";
import { flowchartCoverage } from "./coverage/flowchart-coverage";
import { canonical, coverage, documentFrom, family } from "../../build/family-descriptor";

export const flowchartDescriptor = family({
	operation: "buildFlowchart",
	path: "/api/v1/flowcharts/build",
	type: flowchartDiagramType,
	canvasRoles: {
		swimlane: (_scene, node) => node.shape === "rectangle" && !node.icon,
		"swimlane-header": (_scene, node) => node.shape === "rectangle" && !node.icon,
		zone: (_scene, node) => node.shape === "rectangle",
	},
	canonical: canonical(
		FlowchartDiagram,
		flowchartDiagramType,
		validateFlowchartDiagram,
		(diagram) => Result.succeed(renderFlowchartDiagram(diagram)),
		flowchartCounts,
	),
	validationError: FlowchartValidationError,
	toDocument: documentFrom(flowchartDiagramType, flowchartDocumentFromDiagram),
	coverage: coverage(flowchartDiagramType, flowchartCoverage),
	build: flowchartBuild,
	docs: flowchartFamilyDocs,
	toolLabels: (spec) =>
		Object.values(spec.nodes).map((node) => (typeof node === "string" ? node : node.label)),
});
