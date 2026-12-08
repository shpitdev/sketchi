import { familyForType } from "@sketchi/diagrams/family-registry";
import { type Meta, type StoryObj } from "@storybook/react-vite";

import { wireframeScenarios } from "@sketchi/diagram-scenarios";
import { wireframeStressFixtures } from "@sketchi/diagrams/families/wireframe/fixtures";

import { GenerationWorkspace } from "./generation-workspace";
import { scenarioDiagram } from "./scenario";

const wireframeFixture = familyForType("wireframe").fixture;

const meta = {
	title: "Diagram Types/Wireframe",
	component: GenerationWorkspace,
	args: {
		diagram: wireframeFixture,
	},
} satisfies Meta<typeof GenerationWorkspace>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Ready: Story = {};

export const MobileLogin: Story = {
	args: { diagram: scenarioDiagram(wireframeScenarios, "mobile-login-wireframe") },
};

export const SaasDashboard: Story = {
	args: { diagram: scenarioDiagram(wireframeScenarios, "saas-dashboard-wireframe") },
};

export const AccountSettings: Story = {
	args: { diagram: scenarioDiagram(wireframeScenarios, "account-settings-wireframe") },
};

export const ProductPage: Story = {
	args: { diagram: scenarioDiagram(wireframeScenarios, "product-page-wireframe") },
};

export const SignupFlow: Story = {
	args: { diagram: wireframeStressFixtures["signupFlow"]! },
};

export const TabletModal: Story = {
	args: { diagram: wireframeStressFixtures["tabletModal"]! },
};

export const DenseMobile: Story = {
	args: { diagram: wireframeStressFixtures["dense"]! },
};
