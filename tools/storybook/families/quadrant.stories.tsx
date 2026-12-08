import { familyForType } from "@sketchi/diagrams/family-registry";
import { type Meta, type StoryObj } from "@storybook/react-vite";
import { Result } from "effect";

import { quadrantScenarios } from "@sketchi/diagram-scenarios";
import { parseQuadrantDiagram } from "@sketchi/diagrams/families/quadrant/document";

import { GenerationWorkspace } from "./generation-workspace";
import { scenarioDiagram } from "./scenario";

const quadrantFixture = familyForType("quadrant").fixture;

const meta = {
	title: "Diagram Types/Quadrant",
	component: GenerationWorkspace,
	args: {
		diagram: quadrantFixture,
	},
} satisfies Meta<typeof GenerationWorkspace>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Ready: Story = {};

export const CrowdedBacklog: Story = {
	args: { diagram: scenarioDiagram(quadrantScenarios, "effort-impact-quadrant-v2") },
};

export const EisenhowerMatrix: Story = {
	args: { diagram: scenarioDiagram(quadrantScenarios, "eisenhower-matrix-quadrant-v2") },
};

export const CompetitorPositioning: Story = {
	args: { diagram: scenarioDiagram(quadrantScenarios, "competitor-positioning-quadrant-v2") },
};

export const BoundaryPoints: Story = {
	args: {
		diagram: parseQuadrantDiagram({
			...quadrantFixture,
			id: "boundary-points",
			title: "Points on every edge",
			points: [
				{ label: "Origin", x: 0, y: 0 },
				{ label: "Far corner", x: 1, y: 1 },
				{ label: "Center", x: 0.5, y: 0.5 },
				{ label: "Left edge", x: 0, y: 0.5 },
				{ label: "Top middle", x: 0.5, y: 1 },
				{ label: "On the vertical line", x: 0.5, y: 0.25 },
				{ label: "On the horizontal line", x: 0.8, y: 0.5 },
			],
		}).pipe(Result.getOrThrow),
	},
};

export const SharedPosition: Story = {
	args: {
		diagram: parseQuadrantDiagram({
			...quadrantFixture,
			id: "shared-position",
			title: "Ten items scored alike",
			points: Array.from({ length: 10 }, (_, index) => ({
				label: `Item ${index + 1}`,
				x: 0.7,
				y: 0.7,
			})),
		}).pipe(Result.getOrThrow),
	},
};
