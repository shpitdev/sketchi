import { familyForType } from "@sketchi/diagrams/family";
import { type Meta, type StoryObj } from "@storybook/react-vite";

import { erScenarios } from "@sketchi/diagram-scenarios";
import { orgChartEr } from "@sketchi/diagrams/families/er/document";

import { GenerationWorkspace } from "../../../apps/studio/src/features/generation-workspace/index";
import { scenarioDiagram } from "./scenario";

const erFixture = familyForType("er").fixture;

const meta = {
	title: "Diagram Types/Er",
	component: GenerationWorkspace,
	args: {
		diagram: erFixture,
		status: "ready",
	},
} satisfies Meta<typeof GenerationWorkspace>;

export default meta;

type Story = StoryObj<typeof meta>;

/** Customers, orders, order items and products, each line from key to key. */
export const Ready: Story = {};

/** A self-reference on its own table and optional ends drawn with rings. */
export const SelfReference: Story = {
	args: { diagram: orgChartEr },
};

/** Two tables joined many-to-many through a join table with a composite key. */
export const JoinTable: Story = {
	args: { diagram: scenarioDiagram(erScenarios, "course-enrollment-er-v2") },
};

/** Twelve tables in balanced columns, long links through corridors between tables. */
export const LargeSchema: Story = {
	args: { diagram: scenarioDiagram(erScenarios, "saas-workspace-er-v2") },
};
