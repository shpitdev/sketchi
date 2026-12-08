import { familyForType } from "@sketchi/diagrams/family-registry";
import { type Meta, type StoryObj } from "@storybook/react-vite";

import { orgChartScenarios } from "@sketchi/diagram-scenarios";
import { orgChartStressFixtures } from "@sketchi/diagrams/families/org-chart/fixtures";

import { GenerationWorkspace } from "./generation-workspace";
import { scenarioDiagram } from "./scenario";

const orgChartFixture = familyForType("org-chart").fixture;

const meta = {
	title: "Diagram Types/Org Chart",
	component: GenerationWorkspace,
	args: {
		diagram: orgChartFixture,
	},
} satisfies Meta<typeof GenerationWorkspace>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Ready: Story = {};

export const Startup: Story = {
	args: { diagram: scenarioDiagram(orgChartScenarios, "startup-team-org-chart-v2") },
};

export const Department: Story = {
	args: { diagram: scenarioDiagram(orgChartScenarios, "engineering-department-org-chart-v2") },
};

export const AssistantAndDottedLine: Story = {
	args: { diagram: scenarioDiagram(orgChartScenarios, "leadership-dotted-line-org-chart-v2") },
};

export const DepartmentRegions: Story = {
	args: { diagram: scenarioDiagram(orgChartScenarios, "sales-regions-org-chart-v2") },
};

export const EightyPeople: Story = {
	args: { diagram: orgChartStressFixtures.eighty },
};
