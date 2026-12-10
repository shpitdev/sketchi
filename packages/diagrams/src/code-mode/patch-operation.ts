import { type ArtifactStorage } from "../artifacts/artifact-storage";
import { buildResponse } from "../build/family-build-pipeline";
import { type BuildRuntimeEnvironment } from "../build/host-environment";
import { applyDiagramPatch } from "../patch/apply-patch";
import {
	ApplyDiagramPatchRequest,
	type ApplyDiagramPatchResult,
	DIAGRAM_PATCH_OPERATION_NAMES,
} from "../patch/patch-schemas";
import { applyDiagramPatchDeclarations } from "./declarations/apply-diagram-patch.generated";
import { type CodeModeOperation } from "./operation";
import { requestTypes } from "./type-declarations";

const DELIVERY_OPTIONS = `{ artifactFormats: ["scene", "excalidraw", "png"], inlineArtifacts: [] }`;

const PATCH_OPERATION_SUMMARY = [
	"- setDefaultStyle: set fallback strokeColor, fillColor, textColor, or backgroundColor for the scene.",
	"- setStyle: style selected nodes, edges, labels, or scopes.",
	"- setShape: change selected node shapes to rectangle, diamond, ellipse, circle, or polygon.",
	"- translate: move selected nodes/edges/text by dx and dy; connectivity is preserved by default.",
	"- replaceText: replace selected node labels, edge labels, or text elements. Use this for label edits. On a mindmap, org chart or sequence artifact, a patch of only replaceText operations on topics, names, participants or messages lays the diagram out again, so a longer label fits; mixed with other operations, the text must fit its node.",
	"- rerouteEdges: reroute selected edges after movement or shape changes.",
	"- insert/remove/replace: structurally edit elements while retaining stable ids.",
	"- reorder: move existing ids in the explicit back-to-front zOrder.",
	"- group/ungroup: add or remove stable composition group ids.",
].join("\n");

const PATCH_OPERATIONS_EXAMPLE = `[
  { "op": "setDefaultStyle", "style": { "strokeColor": "#111827", "fillColor": "#ffffff", "textColor": "#111827" } },
  { "op": "setStyle", "selector": { "nodeIds": ["gate"] }, "style": { "strokeColor": "#7c3aed", "fillColor": "#ede9fe" } },
  { "op": "setShape", "selector": { "nodeIds": ["gate"] }, "shape": "diamond" },
  { "op": "translate", "selector": { "nodeIds": ["gate"] }, "dx": 24, "dy": -12 },
  { "op": "replaceText", "selector": { "nodeIds": ["ship"] }, "text": "Ship to production" },
  { "op": "rerouteEdges", "selector": { "scope": "edges" } },
  { "op": "insert", "afterId": "gate", "elements": [{ "type": "text", "id": "note", "text": "Review", "x": 10, "y": 10, "fontSize": 18 }] },
  { "op": "replace", "id": "note", "element": { "type": "text", "id": "note", "text": "Approved", "x": 10, "y": 10, "fontSize": 18 } },
  { "op": "reorder", "ids": ["note"], "beforeId": "gate" },
  { "op": "group", "ids": ["gate", "note"], "groupId": "approval-group" },
  { "op": "ungroup", "ids": ["note"], "groupId": "approval-group" },
  { "op": "remove", "selector": { "ids": ["note"] } }
]`;

const FULL_PATCH_REQUEST_EXAMPLE = `{
  source: { artifactId: built.artifact.artifactId },
  intent: "Highlight one topic and rename another",
  operations: [
    { op: "setStyle", selector: { labels: ["Product"] }, style: { strokeColor: "#7c3aed", fillColor: "#ede9fe" } },
    { op: "replaceText", selector: { labels: ["Operations"] }, text: "Launch ops" }
  ],
  options: { artifactFormats: ["scene", "excalidraw", "png"], inlineArtifacts: [], preserveConnectivity: true }
}`;

const REPLACE_TEXT_EXAMPLE = `async () => {
  const built = await sketchi.buildMindmap({
    spec: {
      title: "Launch plan",
      root: { label: "Launch", children: [{ label: "Product" }, { label: "Operations" }] },
    },
  });

  if (!built.ok) return built;

  return sketchi.applyDiagramPatch({
    source: { artifactId: built.artifact.artifactId },
    intent: "Rename a topic without rebuilding the structure.",
    operations: [
      {
        op: "replaceText",
        selector: { labels: ["Operations"] },
        text: "Launch operations",
      },
    ],
    options: ${DELIVERY_OPTIONS},
  });
}`;

const replaceTextExample = {
	title: "Rename an accepted mindmap topic with replaceText",
	language: "js" as const,
	code: REPLACE_TEXT_EXAMPLE,
};
// The example builds a mindmap first.
const renameTopicExamples = (offered: ReadonlySet<string>) =>
	offered.has("buildMindmap") ? [replaceTextExample] : [];

export type ApplyDiagramPatchOperation = CodeModeOperation<
	"patch",
	"applyDiagramPatch",
	typeof ApplyDiagramPatchRequest,
	ApplyDiagramPatchResult,
	ArtifactStorage | BuildRuntimeEnvironment
>;

export const applyDiagramPatchOperation: ApplyDiagramPatchOperation = {
	name: "applyDiagramPatch",
	kind: "patch",
	docs: (offered) => ({
		index: {
			role: "helper",
			rank: 50,
			summary:
				'applyDiagramPatch applies deterministic style, shape, text, move or structural edits to an accepted artifact other than a flowchart; docs({ topic: "applyDiagramPatch" })',
			executeSummary:
				'applyDiagramPatch edits other artifacts; docs({ topic: "applyDiagramPatch" })',
		},
		entries: [
			{
				order: 21,
				entry: {
					id: "applyDiagramPatch",
					kind: "operation",
					title: "applyDiagramPatch",
					topic: "applyDiagramPatch",
					keywords: [
						"patch",
						"style",
						"shape",
						"selector",
						"color",
						"translate",
						"text",
						"reroute",
					],
					snippet: "Apply deterministic visual or structural changes to an accepted artifact.",
					content: [
						'Primary path: source: { artifactId: "<accepted artifact id>" }, a short intent, and operations.',
						`Supported operation names: ${DIAGRAM_PATCH_OPERATION_NAMES.join(", ")}.`,
						PATCH_OPERATION_SUMMARY,
						"- Selectors target nodeIds, edgeIds, labels, element ids, kinds, or broad scopes. Colors are 6-digit hex strings such as #7c3aed for strokeColor, fillColor, textColor, and backgroundColor.",
						"- For a CanvasSpec, insert, remove, replace, reorder, group, and ungroup support iterative structural editing. Stable ids are mandatory; connectivity is preserved unless options.preserveConnectivity is false.",
						"- Execute includes hosted visual proof (PNG) after an accepted patch by default; explicit artifactFormats override this.",
						`- A flowchart is not patched: applyDiagramPatch refuses it with unsupported_operation.${offered.has("editFlowchart") ? " Change it with editFlowchart." : ""}`,
						"",
						requestTypes("applyDiagramPatch", applyDiagramPatchDeclarations),
					].join("\n"),
					examples: [
						{
							title: "Patch request envelope",
							language: "ts",
							code: FULL_PATCH_REQUEST_EXAMPLE,
						},
						...renameTopicExamples(offered),
					],
				},
			},
			{
				order: 22,
				entry: {
					id: "patchOperations",
					kind: "schema",
					title: "Patch operation vocabulary",
					topic: "patchOperations",
					keywords: [
						"patch",
						"operation",
						"operations",
						"op",
						"enum",
						"replaceText",
						"setText",
						"setLabel",
						"rename",
						"label",
						"text",
						"style",
						"shape",
						"translate",
						"rerouteEdges",
					],
					snippet: "Allowed applyDiagramPatch operation names and the fields each operation needs.",
					content: [
						`Allowed op values: ${DIAGRAM_PATCH_OPERATION_NAMES.join(", ")}.`,
						PATCH_OPERATION_SUMMARY,
						"Use replaceText for label edits. Do not use setText, setLabel, rename, relabel, text, updateLabel, or setNodeLabel.",
						'Selection-based operations use nodeIds, edgeIds, ids, labels, kinds, or scope. Structural insert/replace/reorder/group operations use stable element ids directly. The example below shows every operation\'s fields; docs({ topic: "applyDiagramPatch" }) has the full request type.',
						"Style patches use strokeColor, fillColor, textColor, and backgroundColor.",
						"If a shape change causes arrow_overlap or text_overflow during export, retry with rerouteEdges or translate, or rebuild with more space.",
					].join("\n"),
					examples: [
						{
							title: "Every supported patch operation",
							language: "json",
							code: PATCH_OPERATIONS_EXAMPLE,
						},
						...renameTopicExamples(offered),
					],
				},
			},
		],
		guideExamples: renameTopicExamples(offered).map((example) => ({
			topic: "examples",
			rank: 30,
			example,
		})),
		issueLines: [
			{
				rank: 80,
				line: "- unknown_patch_target: the patch selector does not match the accepted artifact.",
			},
			{
				rank: 90,
				line: "- unsupported_patch_operation on operations.[n].op: use an allowed op from patchOperations or the issue hint.",
			},
		],
	}),
	declarations: applyDiagramPatchDeclarations,
	request: ApplyDiagramPatchRequest,
	run: (input) => buildResponse(applyDiagramPatch(input)),
};
