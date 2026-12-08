import { familyForType } from "@sketchi/diagrams/family-registry";
import { type Meta, type StoryObj } from "@storybook/react-vite";

import { stateMachineScenarios } from "@sketchi/diagram-scenarios";
import { mediaPlayerStateMachine } from "@sketchi/diagrams/families/state-machine/document";

import { GenerationWorkspace } from "./generation-workspace";
import { scenarioDiagram } from "./scenario";

const stateMachineFixture = familyForType("state-machine").fixture;

const meta = {
	title: "Diagram Types/StateMachine",
	component: GenerationWorkspace,
	args: {
		diagram: stateMachineFixture,
	},
} satisfies Meta<typeof GenerationWorkspace>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Ready: Story = {};

export const Composite: Story = {
	args: { diagram: mediaPlayerStateMachine },
};

export const OrderLifecycle: Story = {
	args: { diagram: scenarioDiagram(stateMachineScenarios, "order-lifecycle-state-machine") },
};

export const SelfLoops: Story = {
	args: { diagram: scenarioDiagram(stateMachineScenarios, "turnstile-state-machine") },
};

export const ChoiceAndComposite: Story = {
	args: { diagram: scenarioDiagram(stateMachineScenarios, "connection-retry-state-machine") },
};
