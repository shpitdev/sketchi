import { familyForType } from "@sketchi/diagrams/family-registry";
import { type Meta, type StoryObj } from "@storybook/react-vite";

import { vennScenarios } from "@sketchi/diagram-scenarios";
import { vennStressFixtures } from "@sketchi/diagrams/families/venn/fixtures";

import { GenerationWorkspace } from "./generation-workspace";
import { scenarioDiagram } from "./scenario";

const vennFixture = familyForType("venn").fixture;

const meta = {
	title: "Diagram Types/Venn",
	component: GenerationWorkspace,
	args: {
		diagram: vennFixture,
	},
} satisfies Meta<typeof GenerationWorkspace>;

export default meta;

type Story = StoryObj<typeof meta>;

export const ThreeSets: Story = {};

export const TwoSets: Story = {
	args: { diagram: vennStressFixtures.twoSets },
};

export const DenseCentre: Story = {
	args: { diagram: scenarioDiagram(vennScenarios, "plan-features-venn") },
};

export const HeavyMiddle: Story = {
	args: { diagram: vennStressFixtures.heavyCenter },
};

export const LongItemsAndColors: Story = {
	args: { diagram: vennStressFixtures.heavySingles },
};

export const Counts: Story = {
	args: { diagram: vennStressFixtures.counts },
};

export const EmptySets: Story = {
	args: { diagram: vennStressFixtures.empty },
};
