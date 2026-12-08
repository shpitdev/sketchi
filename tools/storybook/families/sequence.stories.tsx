import {
	apiRequestSequence,
	selfMessageSequence,
} from "@sketchi/diagrams/families/sequence/fixtures";
import { sequenceFixture } from "@sketchi/diagrams/families/sequence/sample-sequence";
import { type Meta, type StoryObj } from "@storybook/react-vite";

import { GenerationWorkspace } from "./generation-workspace";

const meta = {
	title: "Diagram Types/Sequence",
	component: GenerationWorkspace,
	args: {
		diagram: sequenceFixture,
	},
} satisfies Meta<typeof GenerationWorkspace>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Ready: Story = {};

export const ApiRequestWithCacheMiss: Story = {
	args: {
		diagram: apiRequestSequence,
	},
};

export const SelfMessages: Story = {
	args: {
		diagram: selfMessageSequence,
	},
};
