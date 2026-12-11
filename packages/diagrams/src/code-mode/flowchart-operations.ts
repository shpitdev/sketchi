import { getArtifact } from "../artifacts/get-artifact";
import { GetArtifactRequest, type GetArtifactResult } from "../artifacts/get-artifact-schemas";
import { type ArtifactStorage } from "../artifacts/artifact-storage";
import { editFlowchart } from "../build/edit-flowchart";
import { EditFlowchartRequest, type EditFlowchartResult } from "../build/edit-flowchart-schemas";
import { buildResponse } from "../build/family-build-pipeline";
import { type BuildRuntimeEnvironment } from "../build/host-environment";
import { buildFlowchart } from "../build/run-family-build";
import { type BuildFlowchartResult, type flowchartBuild } from "../families/flowchart/build";
import {
	FLOWCHART_MAX_EDGES,
	FLOWCHART_MAX_ISSUES,
	FLOWCHART_MAX_NODES,
} from "../families/flowchart/document/diagram-schemas";
import { flowchartDescriptor } from "../families/flowchart/family";
import { FLOWCHART_EDIT_RULES } from "../families/flowchart/rules";
import { buildFlowchartDeclarations } from "./declarations/build-flowchart.generated";
import { editFlowchartDeclarations } from "./declarations/edit-flowchart.generated";
import { getArtifactDeclarations } from "./declarations/get-artifact.generated";
import { familyOperation } from "./family-operation";
import { type CodeModeOperation } from "./operation";
import { type OperationDocs } from "./operation-docs";
import { requestTypes } from "./type-declarations";

/** @public */
export type BuildServices = ArtifactStorage | BuildRuntimeEnvironment;

const DELIVERY_OPTIONS = `{ artifactFormats: ["scene", "excalidraw", "png"], inlineArtifacts: [] }`;

const ACCEPTANCE_LOOP_EXAMPLE = `async () => {
  const built = await sketchi.buildFlowchart({
    spec: {
      title: "Approval flow",
      nodes: { request: "Request", approved: "Approved?", done: "Done", revise: "Revise" },
      edges: [
        ["request", "approved"],
        ["approved", "done", "yes"],
        ["approved", "revise", "no"],
      ],
    },
  });

  if (!built.ok) return built;

  // A later change is an edit by id or label, never a patch over the drawing.
  return sketchi.editFlowchart({
    artifactId: built.artifact.artifactId,
    edits: [
      { op: "insert", node: { notify: "Notify requester" }, between: ["approved", "revise"] },
      { op: "set", nodes: { approved: { color: "purple" } } },
    ],
    options: ${DELIVERY_OPTIONS},
  });
}`;

const CIRCLE_TO_DIAMOND_EXAMPLE = `async () => sketchi.buildFlowchart({
  spec: {
    title: "Purple decision",
    direction: "LR",
    nodes: {
      start: "Start",
      choice: { label: "Continue?", shape: "diamond", color: "purple" },
      yes: "Continue",
      no: "Stop",
    },
    edges: [
      ["start", "choice"],
      ["choice", "yes", "yes"],
      ["choice", "no", "no"],
    ],
  },
  options: ${DELIVERY_OPTIONS},
})`;

const INVALID_FIRST_EXAMPLE = `async () => {
  const built = await sketchi.buildFlowchart({
    spec: {
      title: "Broken branch",
      nodes: { start: "Start", choice: "Ready?", done: "Done" },
      edges: [
        ["start", "choice"],
        ["choice", "done"],
        ["choice", "retry"]
      ],
    },
  });

  if (!built.ok) {
    return {
      repairNeeded: true,
      issues: built.issues.map((issue) => ({
        code: issue.code,
        hint: issue.hint,
        ref: issue.ref,
      })),
    };
  }

  return built;
}`;

const flowchartDocs = flowchartDescriptor.docs;
const purpleDecision = {
	title: "A purple decision diamond in one build",
	language: "js" as const,
	code: CIRCLE_TO_DIAMOND_EXAMPLE,
};

export type BuildFlowchartOperation = CodeModeOperation<
	"build",
	"buildFlowchart",
	typeof flowchartBuild.contracts.input,
	BuildFlowchartResult,
	BuildServices
>;

export const buildFlowchartOperation: BuildFlowchartOperation = familyOperation({
	operation: flowchartDescriptor.operation,
	request: flowchartDescriptor.contracts.input,
	docs: flowchartDocs,
	declarations: buildFlowchartDeclarations,
	codeParameter: {
		kind: "block",
		lines: [
			`buildFlowchart (${flowchartDocs.summary}): ${flowchartDocs.spec}.`,
			...flowchartDocs.firstBuildRules,
		],
	},
	guideExamples: [
		{ topic: "agentSequence", rank: 0, example: purpleDecision },
		{ topic: "examples", rank: 10, example: purpleDecision },
		{
			topic: "examples",
			rank: 20,
			example: {
				title: "Invalid graph returns repair hints",
				language: "js",
				code: INVALID_FIRST_EXAMPLE,
			},
		},
		{
			topic: "issues",
			rank: 0,
			example: {
				title: "Return compact repair hints",
				language: "js",
				code: INVALID_FIRST_EXAMPLE,
			},
		},
	],
	issueLines: [
		{
			rank: 10,
			line: "- flowchart: node ids, edges, starts, ends, or decision branches are invalid.",
		},
		{
			rank: 20,
			line: `- flowchart_too_large: the graph exceeds ${FLOWCHART_MAX_NODES} nodes or ${FLOWCHART_MAX_EDGES} edges.`,
		},
		{
			rank: 30,
			line: "- nonterminating_node: a reachable node cannot reach any end. Add an eventual exit; bounded retry loops with an exit are valid.",
		},
		{
			rank: 50,
			line: `- Flowchart semantic issue arrays are capped deterministically at ${FLOWCHART_MAX_ISSUES} entries.`,
		},
	],
	build: (input) => buildResponse(buildFlowchart(input)),
});

/** What an edit needs, carried by the code parameter so an edit takes no docs turn. */
const FLOWCHART_EDIT_SPEC = `editFlowchart({ artifactId, edits }) changes a built flowchart; no read first. ${FLOWCHART_EDIT_RULES.ops}`;
const FLOWCHART_EDIT_LINES = [FLOWCHART_EDIT_RULES.refs];
const acceptanceLoop = {
	title: "Build a flowchart, then edit it by id",
	language: "js" as const,
	code: ACCEPTANCE_LOOP_EXAMPLE,
};
const editFlowchartDocs = (offered: ReadonlySet<string>): OperationDocs => ({
	index: {
		role: "helper",
		rank: 30,
		summary:
			"editFlowchart({ artifactId, edits }) changes a built flowchart by node id or label and stores the result as a new artifact",
		executeSummary:
			"editFlowchart({ artifactId, edits }) changes a flowchart; never rebuild or patch one",
	},
	codeParameter: { kind: "block", lines: [FLOWCHART_EDIT_SPEC, ...FLOWCHART_EDIT_LINES] },
	entries: [
		{
			order: 20,
			entry: {
				id: "editFlowchart",
				kind: "operation",
				title: "editFlowchart",
				// Edits are part of flowcharts; the docs topic list is frozen.
				topic: offered.has("buildFlowchart") ? "buildFlowchart" : "editFlowchart",
				keywords: [
					"edit",
					"change",
					"insert",
					"add",
					"remove",
					"rename",
					"color",
					"move",
					"connect",
					"disconnect",
					"flowchart",
				],
				snippet: "Change a built flowchart by node id or label; the result is a new artifact.",
				content: [
					FLOWCHART_EDIT_SPEC,
					...FLOWCHART_EDIT_LINES,
					"Edits apply in order. One that names an unknown id fails at its path, such as edits[1].between[0], with the nearest ids, and nothing is stored; an edited flowchart that does not build fails with the build's issues.",
					`An accepted edit returns the new artifact (provenance.sourceArtifactId names the one it changed), the full document as normalizedSpec, and the edits.${offered.has("getArtifact") ? ' getArtifact({ artifactId, format: "document" }) reads the document of any flowchart.' : ""}`,
					"",
					requestTypes("editFlowchart", editFlowchartDeclarations),
				].join("\n"),
				examples: offered.has("buildFlowchart")
					? [
							{
								title: "Insert a step, color another and remove a third",
								language: "js",
								code: `async () => {
  const built = await sketchi.buildFlowchart({ spec: { title: "Table service", nodes: { arrive: "Arrive", wait: "Wait for a table", seat: "Seat party", review: "Review the bill", pay: "Pay" }, edges: [["arrive", "wait"], ["wait", "seat"], ["seat", "review"], ["review", "pay"]] } });
  if (!built.ok) return built;
  return sketchi.editFlowchart({ artifactId: built.artifact.artifactId, edits: [{ op: "insert", node: { fraud: "Check for fraud" }, between: ["review", "pay"] }, { op: "set", nodes: { "Seat party": { color: "green" }, wait: null } }] });
}`,
							},
						]
					: [],
			},
		},
	],
	guideExamples: offered.has("buildFlowchart")
		? [
				{ topic: "execute", rank: 0, example: acceptanceLoop },
				{ topic: "examples", rank: 0, example: acceptanceLoop },
			]
		: [],
});

export type EditFlowchartOperation = CodeModeOperation<
	"build",
	"editFlowchart",
	typeof EditFlowchartRequest,
	EditFlowchartResult,
	BuildServices
>;

export const editFlowchartOperation: EditFlowchartOperation = {
	name: "editFlowchart",
	kind: "build",
	docs: editFlowchartDocs,
	declarations: editFlowchartDeclarations,
	request: EditFlowchartRequest,
	run: (input) => buildResponse(editFlowchart(input)),
};

export type GetArtifactOperation = CodeModeOperation<
	"lookup",
	"getArtifact",
	typeof GetArtifactRequest,
	GetArtifactResult,
	BuildServices
>;

export const getArtifactOperation: GetArtifactOperation = {
	name: "getArtifact",
	kind: "lookup",
	docs: (offered) => ({
		index: {
			role: "helper",
			rank: 40,
			summary:
				'getArtifact({ artifactId, format?, inline? }) reads a stored artifact; format "document" is the document a diagram was built from',
			executeSummary:
				'getArtifact({ artifactId, format? }) reads an artifact; "document" is the document it was built from',
		},
		entries: [
			{
				order: 19,
				entry: {
					id: "getArtifact",
					kind: "operation",
					title: "getArtifact",
					topic: "getArtifact",
					keywords: ["get", "artifact", "scene", "excalidraw", "png", "format", "inline", "raw"],
					snippet:
						"Retrieve scene, Excalidraw, or hosted PNG artifacts by artifactId after build or patch acceptance.",
					content: [
						`- Reads a stored artifact by the artifactId a build${offered.has("applyDiagramPatch") ? " or applyDiagramPatch" : ""} returned. Do not fetch an accepted artifact just to summarize it; the build result is already the deliverable.`,
						"- format 'scene' is the compact Sketchi patch source; 'excalidraw' is an importable Excalidraw file JSON envelope with type, version, source, elements, appState, and files; 'png' is hosted visual proof, returned as metadata and never inline.",
						"- Hosted responses include url fields for raw artifact downloads: GET /api/v1/artifacts/{artifactId}?format=excalidraw&raw=true returns importable JSON and format=png&raw=true returns image bytes. Pass inline: true only when the harness needs scene or Excalidraw JSON in the response.",
						`- format 'document' is the flowchart document a flowchart artifact was built or edited from, returned inline${offered.has("editFlowchart") ? "; editFlowchart starts from it" : ""}.`,
						"- Edited and patched artifacts return provenance.sourceArtifactId; root artifacts omit provenance.",
						"",
						requestTypes("getArtifact", getArtifactDeclarations),
					].join("\n"),
				},
			},
		],
	}),
	declarations: getArtifactDeclarations,
	request: GetArtifactRequest,
	run: (input) => buildResponse(getArtifact(input)),
};

export type FlowchartOperations = readonly [
	BuildFlowchartOperation,
	EditFlowchartOperation,
	GetArtifactOperation,
];

/** Everything a flowchart-only host offers; none of it imports another family. */
export const flowchartOperations: FlowchartOperations = [
	buildFlowchartOperation,
	editFlowchartOperation,
	getArtifactOperation,
];
