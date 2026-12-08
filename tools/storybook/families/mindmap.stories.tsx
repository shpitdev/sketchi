import { familyForType } from "@sketchi/diagrams/family-registry";
import { type Meta, type StoryObj } from "@storybook/react-vite";
import { Result } from "effect";

import { type MindmapTopic, parseMindmap } from "@sketchi/diagrams/families/mindmap/document";

import { mindmapScenarios } from "@sketchi/diagram-scenarios";

import { GenerationWorkspace } from "./generation-workspace";
import { scenarioDiagram } from "./scenario";

const mindmapFixture = familyForType("mindmap").fixture;

const meta = {
	title: "Diagram Types/Mindmap",
	component: GenerationWorkspace,
	args: {
		diagram: mindmapFixture,
	},
} satisfies Meta<typeof GenerationWorkspace>;

export default meta;

type Story = StoryObj<typeof meta>;

function map(title: string, root: MindmapTopic) {
	return parseMindmap({ id: title.toLowerCase().replaceAll(" ", "-"), title, root }).pipe(
		Result.getOrThrow,
	);
}

export const Ready: Story = {};

export const Brainstorm: Story = {
	args: { diagram: scenarioDiagram(mindmapScenarios, "team-offsite-mindmap-v2") },
};

export const StudyNotes: Story = {
	args: { diagram: scenarioDiagram(mindmapScenarios, "photosynthesis-study-mindmap-v2") },
};

export const ProductPlan: Story = {
	args: { diagram: scenarioDiagram(mindmapScenarios, "app-launch-planning-mindmap-v2") },
};

export const LargeRoadmap: Story = {
	args: { diagram: scenarioDiagram(mindmapScenarios, "ml-roadmap-mindmap-v2") },
};

export const DeepClassification: Story = {
	args: { diagram: scenarioDiagram(mindmapScenarios, "animal-kingdom-mindmap-v2") },
};

export const RightToLeft: Story = {
	args: {
		diagram: {
			...scenarioDiagram(mindmapScenarios, "team-offsite-mindmap-v2"),
			layout: { direction: "RL" },
		},
	},
};

export const ManyBranches: Story = {
	args: {
		diagram: map("Flat list", {
			label: "Topics",
			children: Array.from({ length: 24 }, (_, index) => ({ label: `Item number ${index + 1}` })),
		}),
	},
};

export const DeepChain: Story = {
	args: {
		diagram: map("Deep chain", {
			label: "Root idea",
			children: [
				["First", "Second", "Third", "Fourth", "Fifth", "Sixth"].reduceRight<MindmapTopic>(
					(child, label) => ({ label: `${label} step`, children: [child] }),
					{ label: "Seventh step" },
				),
			],
		}),
	},
};

export const LongLabels: Story = {
	args: {
		diagram: map("Long labels", {
			label: "A central topic with a rather long descriptive label",
			children: [
				{
					label: "A main branch whose label runs on for several words",
					children: [
						{ label: "A detail with an unusually verbose explanation attached to it" },
						{ label: "Short" },
					],
				},
				{
					label: "Second",
					children: [
						{ label: "Another fairly long subtopic label that needs wrapping" },
						{ label: "Tiny" },
					],
				},
				{ label: "Third" },
			],
		}),
	},
};
