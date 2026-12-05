import { familyForType } from "@sketchi/diagrams/family";
import { type Meta, type StoryObj } from "@storybook/react-vite";

import { sankeyScenarios } from "@sketchi/diagram-scenarios";
import { sankeyStressFixtures } from "@sketchi/diagrams/families/sankey/fixtures";

import { GenerationWorkspace } from "../../../apps/studio/src/features/generation-workspace/index";
import { scenarioDiagram } from "./scenario";

const sankeyFixture = familyForType("sankey").fixture;

const meta = {
	title: "Diagram Types/Sankey",
	component: GenerationWorkspace,
	args: {
		diagram: sankeyFixture,
		status: "ready",
	},
} satisfies Meta<typeof GenerationWorkspace>;

export default meta;

type Story = StoryObj<typeof meta>;

/** Three departments' cloud spend across four services, each band in its department's color. */
export const Ready: Story = {};

/** Flows from 2 to 310: slivers draw at the 3 px floor and keep their exact values beside them. */
export const CloudBudget: Story = {
	args: { diagram: scenarioDiagram(sankeyScenarios, "cloud-budget-sankey-v2") },
};

/** Traffic sources through landing pages to outcomes, ordered to cross as few bands as possible. */
export const WebsiteTraffic: Story = {
	args: { diagram: scenarioDiagram(sankeyScenarios, "website-traffic-sankey-v2") },
};

/** A hiring funnel whose shared drop-offs line up with the outcomes in the last column. */
export const HiringFunnel: Story = {
	args: { diagram: scenarioDiagram(sankeyScenarios, "hiring-funnel-sankey-v2") },
};

/** Five columns; gas imports skip to the sectors through the gaps of the columns between. */
export const CityEnergy: Story = {
	args: { diagram: scenarioDiagram(sankeyScenarios, "city-energy-sankey-v2") },
};

/** A funnel with one drop-off per stage, each beside the stage it leaves. */
export const StageDropOffs: Story = {
	args: { diagram: sankeyStressFixtures.stageDropOffs },
};
