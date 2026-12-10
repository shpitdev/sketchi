import { CANVAS_ICON_ELEMENT, CANVAS_LIMITS } from "@sketchi/drawing";
import { type ArtifactStorage } from "../artifacts/artifact-storage";
import { buildResponse } from "../build/family-build-pipeline";
import { type BuildRuntimeEnvironment } from "../build/host-environment";
import { createCanvas } from "../canvas/create-canvas";
import { CreateCanvasRequest, type CreateCanvasResult } from "../canvas/create-canvas-schemas";
import { createCanvasDeclarations } from "./declarations/create-canvas.generated";
import { type CodeModeOperation } from "./operation";
import { listed } from "./operation-docs";
import { requestTypes } from "./type-declarations";

const CANVAS_SUMMARY = "hand-placed CanvasSpec, only for layouts no builder covers (illustration)";
const DELIVERY_OPTIONS = `{ artifactFormats: ["scene", "excalidraw", "png"], inlineArtifacts: [] }`;

const CREATE_CANVAS_EXAMPLE = `async () => sketchi.createCanvas({
  spec: {
    kind: "canvas", version: 1, diagramId: "signup-form", title: "Signup form",
    width: 960, height: 560, accentColor: "#1f2937", backgroundColor: "#ffffff",
    layers: [{ id: "screens", name: "Screens" }, { id: "flow", name: "Flow" }],
    elements: [
      { type: "node", id: "form", nodeId: "form", shape: "rectangle", x: 80, y: 80, width: 220, height: 160, label: "Signup form\\nEmail\\nPassword", layerId: "screens", fillColor: "#dbeafe" },
      { type: "node", id: "verify", nodeId: "verify", shape: "rectangle", x: 380, y: 80, width: 220, height: 160, label: "Check your inbox\\nResend link", layerId: "screens", fillColor: "#dcfce7" },
      { type: "node", id: "welcome", nodeId: "welcome", shape: "rectangle", x: 680, y: 80, width: 220, height: 160, label: "Welcome\\nStart tour", layerId: "screens", fillColor: "#fef3c7" },
      { type: "arrow", id: "form-verify", edgeId: "form-verify", sourceNodeId: "form", targetNodeId: "verify", points: [{x:300,y:160},{x:380,y:160}], label: "submit", layerId: "flow" },
      { type: "arrow", id: "verify-welcome", edgeId: "verify-welcome", sourceNodeId: "verify", targetNodeId: "welcome", points: [{x:600,y:160},{x:680,y:160}], label: "open link", layerId: "flow" }
    ],
    layouts: [{ type: "row", ids: ["form", "verify", "welcome"], x: 80, y: 80, gap: 80 }],
    zOrder: ["form", "verify", "welcome", "form-verify", "verify-welcome"]
  },
  options: ${DELIVERY_OPTIONS}
})`;

const NAMED_BUILDER_COVERS = [
	[
		"buildFlowchart",
		"processes, request flows and how systems or packages interact are flowcharts",
	],
	["buildErDiagram", "database schemas are ER diagrams"],
	["buildClassDiagram", "object models are class diagrams"],
	["buildOrgChart", "team structures are org charts"],
	["buildVennDiagram", "overlapping sets are Venn diagrams"],
	["buildSankey", "weighted flows are Sankey diagrams"],
	["buildQuadrantChart", "2×2 matrices are quadrant charts"],
] as const;
const UNNAMED_BUILDER_COVERS = [
	["buildMindmap", "topic hierarchies"],
	["buildSequenceDiagram", "participant interactions"],
	["buildTimeline", "chronologies"],
	["buildChart", "bar, line or pie charts"],
] as const;

/** The sentence sending what an offered builder covers to that builder, after a space. */
function builderCovers(offered: ReadonlySet<string>): string {
	const unnamed = UNNAMED_BUILDER_COVERS.flatMap(([builder, covers]) =>
		offered.has(builder) ? [covers] : [],
	);
	const clauses = [
		...NAMED_BUILDER_COVERS.flatMap(([builder, covers]) =>
			offered.has(builder) ? [`${covers} (${builder})`] : [],
		),
		...(unnamed.length === 0
			? []
			: [`${listed(unnamed, "and")} have their own builder${unnamed.length === 1 ? "" : "s"}`]),
	].join("; ");
	return clauses === "" ? "" : ` ${clauses.charAt(0).toUpperCase()}${clauses.slice(1)}.`;
}

export type CreateCanvasOperation = CodeModeOperation<
	"build",
	"createCanvas",
	typeof CreateCanvasRequest,
	CreateCanvasResult,
	ArtifactStorage | BuildRuntimeEnvironment
>;

export const createCanvasOperation: CreateCanvasOperation = {
	name: "createCanvas",
	kind: "build",
	docs: (offered) => ({
		index: {
			role: "builder",
			summary: CANVAS_SUMMARY,
			executeCaveat: 'so only createCanvas needs docs({ topic: "createCanvas" }) first',
		},
		codeParameter: { kind: "note", line: `- createCanvas: ${CANVAS_SUMMARY}.` },
		entries: [
			{
				order: 18,
				entry: {
					id: "createCanvas",
					kind: "operation",
					title: "createCanvas",
					topic: "createCanvas",
					keywords: [
						"canvas",
						"arbitrary",
						"erd",
						"dashboard",
						"grid",
						"layers",
						"groups",
						"polygon",
					],
					snippet:
						"Hand-place a layout no builder covers (an illustration) as a versioned CanvasSpec.",
					content: [
						`Use createCanvas only for layouts no builder covers, such as illustrations.${offered.has("buildWireframe") ? " UI screens and mockups are wireframes (buildWireframe)." : ""}${builderCovers(offered)} createCanvas accepts CanvasSpec v1, never raw Excalidraw JSON.`,
						"CanvasSpec supports bound and standalone text, rectangle/ellipse/diamond/circle/polygon shapes, lines and bound connectors with arrowheads, frames, icons, groups, layers, explicit back-to-front zOrder, and deterministic row/column/grid/stack/align/distribute layouts.",
						`An icon element ({ type: "icon", id, slug, x, y, width, height }) draws a mark in the largest square its box holds, ${CANVAS_ICON_ELEMENT.minSize}-${CANVAS_ICON_ELEMENT.maxSize} wide; it may be a wordmark${offered.has("searchIcons") ? ' (searchIcons({ q: "Vercel wordmark" }))' : ""}.${offered.has("drawIcon") ? " In place of slug, an icon element or a node's icon takes a drawIcon result." : ""}`,
						"Every element needs a unique stable id. Connectors bind through shape nodeId values; line bindings and text containers use element ids.",
						"Generic validation enforces size, reference, geometry, and composition invariants. Intentional overlap is allowed.",
						"CanvasSpec does not accept SVG, HTML, scripts, data URLs, external URLs, or executable payloads. Use only the typed primitives in the contract.",
						`Limits: ${CANVAS_LIMITS.maxElements} elements (${CANVAS_LIMITS.maxExportedElements} once exported to Excalidraw, where a composed shape counts several), ${CANVAS_LIMITS.maxLayers} layers, ${CANVAS_LIMITS.maxLayouts} layout primitives, ${CANVAS_LIMITS.maxPointsPerElement} points per element, ${CANVAS_LIMITS.maxGroupsPerElement} groups per element, ${CANVAS_LIMITS.maxTextLength} characters per text element, ${CANVAS_LIMITS.maxDimension} canvas units per dimension, and ${CANVAS_LIMITS.maxSerializedBytes / 1_000_000} MB serialized input. These are ceilings, not targets: a canvas reads best well under them, and a crowded one reads better split.`,
						...(offered.has("applyDiagramPatch")
							? [
									"Use applyDiagramPatch structural operations for iterative edits without regenerating the whole scene.",
								]
							: []),
						"The repository examples include executable dashboard/chart, wireframe, and dense 120-element cases.",
						"",
						requestTypes("createCanvas", createCanvasDeclarations),
					].join("\n"),
					examples: [
						{
							title: "Signup form with layers, bindings, layout, and z-order",
							language: "js",
							code: CREATE_CANVAS_EXAMPLE,
						},
					],
				},
			},
		],
		guideExamples: [
			{
				topic: "examples",
				rank: 50,
				example: {
					title: "Signup form through createCanvas",
					language: "js",
					code: CREATE_CANVAS_EXAMPLE,
				},
			},
		],
	}),
	declarations: createCanvasDeclarations,
	request: CreateCanvasRequest,
	run: (input) => buildResponse(createCanvas(input)),
};
