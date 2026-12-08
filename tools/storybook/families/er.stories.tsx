import { familyForType } from "@sketchi/diagrams/family-registry";
import { type Meta, type StoryObj } from "@storybook/react-vite";

import { erScenarios } from "@sketchi/diagram-scenarios";
import { orgChartEr } from "@sketchi/diagrams/families/er/fixtures";

import { GenerationWorkspace } from "./generation-workspace";
import { scenarioDiagram } from "./scenario";

const erFixture = familyForType("er").fixture;

const meta = {
	title: "Diagram Types/Er",
	component: GenerationWorkspace,
	args: {
		diagram: erFixture,
	},
} satisfies Meta<typeof GenerationWorkspace>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Ready: Story = {};

export const SelfReference: Story = {
	args: { diagram: orgChartEr },
};

export const JoinTable: Story = {
	args: { diagram: scenarioDiagram(erScenarios, "course-enrollment-er-v2") },
};

export const LargeSchema: Story = {
	args: { diagram: scenarioDiagram(erScenarios, "saas-workspace-er-v2") },
};
