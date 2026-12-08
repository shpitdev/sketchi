// Positive fixtures deliberately unwrap Results: failure here is invalid test/story data, not user input.
import { Result } from "effect";
import { type ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import { type Meta, type StoryObj } from "@storybook/react-vite";

import { parseFlowchartDiagram } from "@sketchi/diagrams/families/flowchart/document/diagram-validation";
import { flowchartFixture } from "@sketchi/diagrams/families/flowchart/fixtures";

import { renderGraphDiagram } from "@sketchi/diagrams/graph/render-graph/render-graph";
import { SKETCHI_DIAGRAM_STYLE } from "@sketchi/drawing";
import { convertSceneToExcalidraw } from "@sketchi/drawing/excalidraw";
import { renderFlowchartDiagram } from "@sketchi/diagrams/families/flowchart/render";

import { DrawingEditor } from "./drawing-editor";
import {
	groupLogoScene,
	handDrawnLogoScene,
	nodeLogoScene,
	participantLogoScene,
} from "./node-logo-scene.fixtures";

const scene = convertSceneToExcalidraw(renderFlowchartDiagram(flowchartFixture));

const meta = {
	title: "Diagram UI/Components/DrawingEditor",
	component: DrawingEditor,
	args: {
		scene,
		title: "Sketchi onboarding decision flow",
	},
} satisfies Meta<typeof DrawingEditor>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {};

const wideFlowchartScene = convertSceneToExcalidraw(
	renderFlowchartDiagram(
		parseFlowchartDiagram({
			id: "wide-left-to-right-flow",
			title: "Wide left-to-right flow",
			type: "flowchart",
			nodes: [
				{ id: "brief", label: "Brief received", kind: "start" },
				{ id: "structure", label: "Structure diagram", kind: "process" },
				{ id: "review", label: "Review details", kind: "process" },
				{ id: "share", label: "Share diagram", kind: "end" },
			],
			edges: [
				{ id: "brief-structure", source: "brief", target: "structure" },
				{ id: "structure-review", source: "structure", target: "review" },
				{ id: "review-share", source: "review", target: "share" },
			],
			layout: { direction: "LR", edgeRouting: "orthogonal" },
		}).pipe(Result.getOrThrow),
	),
);

export const WideLeftToRight: Story = {
	args: {
		scene: wideFlowchartScene,
		title: "Wide left-to-right Sketchi flowchart",
		viewModeEnabled: true,
		zenModeEnabled: true,
	},
	tags: ["test"],
};

export const EditableEmbed: Story = {
	args: {
		scene: wideFlowchartScene,
		title: "Editable wide Sketchi flowchart",
		viewModeEnabled: false,
		zenModeEnabled: false,
	},
	tags: ["test"],
};

/** Real GitHub, Docker, Vitest, and Cloudflare marks inside their nodes. */
export const NodeLogos: Story = {
	args: {
		scene: convertSceneToExcalidraw(nodeLogoScene("TB")),
		title: "Deploy pipeline with node logos",
		viewModeEnabled: true,
		zenModeEnabled: true,
	},
	tags: ["test"],
};

export const EditableNodeLogosLeftToRight: Story = {
	args: {
		scene: convertSceneToExcalidraw(nodeLogoScene("LR")),
		title: "Editable left-to-right deploy pipeline with node logos",
		viewModeEnabled: false,
		zenModeEnabled: false,
	},
	tags: ["test"],
};

/** Excalidraw's dark theme inverts SVG marks with the canvas: black marks turn light, brand colors keep their hue. */
export const NodeLogosDark: Story = {
	args: {
		scene: convertSceneToExcalidraw(nodeLogoScene("TB")),
		theme: "dark",
		title: "Deploy pipeline with node logos in dark mode",
		viewModeEnabled: true,
		zenModeEnabled: true,
	},
	tags: ["test"],
};

export const HandDrawnNodeLogosDark: Story = {
	args: {
		scene: convertSceneToExcalidraw(handDrawnLogoScene()),
		theme: "dark",
		title: "Deploy pipeline with hand-drawn node logos in dark mode",
		viewModeEnabled: true,
		zenModeEnabled: true,
	},
	tags: ["test"],
};

/** Catalog marks drawn by hand from their recipes, beside an embedded SVG mark without one. */
export const HandDrawnNodeLogos: Story = {
	args: {
		scene: convertSceneToExcalidraw(handDrawnLogoScene()),
		title: "Deploy pipeline with hand-drawn node logos",
		viewModeEnabled: false,
		zenModeEnabled: false,
	},
	tags: ["test"],
};

/** The Vercel mark before its group's name, among node logos. */
export const GroupLogo: Story = {
	args: {
		scene: convertSceneToExcalidraw(groupLogoScene()),
		title: "Request flow with a group logo",
		viewModeEnabled: true,
		zenModeEnabled: true,
	},
	tags: ["test"],
};

/** The Vercel mark at the start of a cloud zone's header. */
export const ZoneLogo: Story = {
	args: {
		scene: convertSceneToExcalidraw(groupLogoScene(true)),
		title: "Request flow with a zone logo",
		viewModeEnabled: true,
		zenModeEnabled: true,
	},
	tags: ["test"],
};

/** GitHub, Cloudflare, and Docker marks in sequence participant headers. */
export const SequenceParticipantLogos: Story = {
	args: {
		scene: convertSceneToExcalidraw(participantLogoScene()),
		title: "Deploy webhook sequence with participant logos",
		viewModeEnabled: true,
		zenModeEnabled: true,
	},
	tags: ["test"],
};

const nativeElement = {
	angle: 0,
	backgroundColor: "#fffdf8",
	boundElements: null,
	endArrowhead: null,
	endBinding: null,
	fillStyle: "hachure",
	frameId: null,
	groupIds: ["svg:native-fixture"],
	height: 180,
	id: "svg-native-fixture-element",
	index: "a0",
	isDeleted: false,
	lastCommittedPoint: null,
	link: null,
	locked: false,
	opacity: 100,
	points: [
		[0, 0],
		[240, 0],
		[240, 180],
		[0, 180],
		[0, 0],
	],
	roughness: 2,
	roundness: null,
	seed: 911,
	startArrowhead: null,
	startBinding: null,
	strokeColor: "#8f707f",
	strokeStyle: "solid",
	strokeWidth: 2,
	type: "line",
	updated: 1,
	version: 1,
	versionNonce: 912,
	width: 240,
	x: 120,
	y: 90,
} as unknown as ExcalidrawElement;

export const NativeEditableElement: Story = {
	args: {
		scene: {
			appState: { viewBackgroundColor: "#fffdf8" },
			elements: [nativeElement],
		},
		title: "Native SVG conversion element",
		viewModeEnabled: false,
		zenModeEnabled: false,
	},
	tags: ["test"],
};

/** Regression examples remain editable so label anchoring can be exercised. */
export const LabeledHorizontalSkips: Story = {
	args: {
		title: "Labeled horizontal paths",
		viewModeEnabled: false,
		zenModeEnabled: false,
		scene: convertSceneToExcalidraw(
			renderGraphDiagram(
				{
					nodes: ["A", "B", "C", "D"].map((id) => ({
						id,
						label: id,
						kind: "process",
						shape: "rectangle" as const,
					})),
					edges: (
						[
							["A", "B"],
							["B", "C"],
							["C", "D"],
							["A", "C"],
							["B", "D"],
						] satisfies [string, string][]
					).map(([source, target], i) => ({
						id: `path-${i}`,
						source,
						target,
						label: `Path ${i}`,
					})),
					layout: { direction: "LR", edgeRouting: "orthogonal" },
				},
				{ id: "horizontal-skips", title: "Paths", style: SKETCHI_DIAGRAM_STYLE },
			),
		),
	},
};
export const LabeledProcessFanOut: Story = {
	args: {
		title: "Labeled process fan-out",
		viewModeEnabled: false,
		zenModeEnabled: false,
		scene: convertSceneToExcalidraw(
			renderGraphDiagram(
				{
					nodes: ["A", "B", "C"].map((id) => ({
						id,
						label: id,
						kind: "process",
						shape: "rectangle" as const,
					})),
					edges: (
						[
							["B", "First"],
							["C", "Second"],
						] satisfies [string, string][]
					).map(([target, label]) => ({
						id: target,
						source: "A",
						target,
						label,
					})),
					layout: { direction: "TB", edgeRouting: "orthogonal" },
				},
				{ id: "process-fanout", title: "Fan-out", style: SKETCHI_DIAGRAM_STYLE },
			),
		),
	},
};
