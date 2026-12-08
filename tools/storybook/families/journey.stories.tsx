import { familyForType } from "@sketchi/diagrams/family-registry";
import { type Meta, type StoryObj } from "@storybook/react-vite";

import { journeyScenarios } from "@sketchi/diagram-scenarios";
import { journeyStressFixtures } from "@sketchi/diagrams/families/journey/fixtures";

import { GenerationWorkspace } from "./generation-workspace";
import { scenarioDiagram } from "./scenario";

const journeyFixture = familyForType("journey").fixture;

const meta = {
	title: "Diagram Types/Journey Map",
	component: GenerationWorkspace,
	args: {
		diagram: journeyFixture,
	},
} satisfies Meta<typeof GenerationWorkspace>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Ready: Story = {};

export const OnlinePurchase: Story = {
	args: { diagram: scenarioDiagram(journeyScenarios, "online-purchase-journey-v2") },
};

export const SaasOnboarding: Story = {
	args: { diagram: scenarioDiagram(journeyScenarios, "saas-onboarding-journey-v2") },
};

export const SupportTicket: Story = {
	args: { diagram: scenarioDiagram(journeyScenarios, "support-ticket-journey-v2") },
};

export const LongStage: Story = {
	args: { diagram: journeyStressFixtures.longStage },
};

export const FortySteps: Story = {
	args: { diagram: journeyStressFixtures.longest },
};
