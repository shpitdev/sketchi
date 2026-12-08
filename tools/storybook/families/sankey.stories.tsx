import { familyForType } from "@sketchi/diagrams/family-registry";
import { type Meta, type StoryObj } from "@storybook/react-vite";

import { sankeyScenarios } from "@sketchi/diagram-scenarios";
import { sankeyStressFixtures } from "@sketchi/diagrams/families/sankey/fixtures";

import { GenerationWorkspace } from "./generation-workspace";
import { scenarioDiagram } from "./scenario";

const sankeyFixture = familyForType("sankey").fixture;

const meta = {
	title: "Diagram Types/Sankey",
	component: GenerationWorkspace,
	args: {
		diagram: sankeyFixture,
	},
} satisfies Meta<typeof GenerationWorkspace>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Ready: Story = {};

export const CloudBudget: Story = {
	args: { diagram: scenarioDiagram(sankeyScenarios, "cloud-budget-sankey-v2") },
};

export const WebsiteTraffic: Story = {
	args: { diagram: scenarioDiagram(sankeyScenarios, "website-traffic-sankey-v2") },
};

export const HiringFunnel: Story = {
	args: { diagram: scenarioDiagram(sankeyScenarios, "hiring-funnel-sankey-v2") },
};

export const CityEnergy: Story = {
	args: { diagram: scenarioDiagram(sankeyScenarios, "city-energy-sankey-v2") },
};

export const StageDropOffs: Story = {
	args: { diagram: sankeyStressFixtures.stageDropOffs },
};
