import { familyForType } from "@sketchi/diagrams/family-registry";
import { type Meta, type StoryObj } from "@storybook/react-vite";

import { classScenarios } from "@sketchi/diagram-scenarios";
import { classStressFixtures } from "@sketchi/diagrams/families/class/fixtures";

import { GenerationWorkspace } from "./generation-workspace";
import { scenarioDiagram } from "./scenario";

const classFixture = familyForType("class").fixture;

const meta = {
	title: "Diagram Types/Class",
	component: GenerationWorkspace,
	args: {
		diagram: classFixture,
	},
} satisfies Meta<typeof GenerationWorkspace>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Ready: Story = {};

export const DomainModel: Story = {
	args: { diagram: scenarioDiagram(classScenarios, "online-shop-domain-class-v2") },
};

export const ObserverPattern: Story = {
	args: { diagram: scenarioDiagram(classScenarios, "observer-pattern-class-v2") },
};

export const OpposingDependencies: Story = {
	args: { diagram: classStressFixtures.opposingDependencies },
};

export const LargeModel: Story = {
	args: { diagram: scenarioDiagram(classScenarios, "library-system-class-v2") },
};

export const RolesAtTheirEnds: Story = {
	args: { diagram: classStressFixtures.memberReservations },
};
