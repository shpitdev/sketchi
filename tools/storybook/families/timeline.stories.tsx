import { familyForType } from "@sketchi/diagrams/family-registry";
import { type Meta, type StoryObj } from "@storybook/react-vite";
import { Result } from "effect";

import { timelineScenarios } from "@sketchi/diagram-scenarios";
import { parseTimelineDiagram } from "@sketchi/diagrams/families/timeline/document";

import { GenerationWorkspace } from "./generation-workspace";
import { scenarioDiagram } from "./scenario";

const timelineFixture = familyForType("timeline").fixture;

const meta = {
	title: "Diagram Types/Timeline",
	component: GenerationWorkspace,
	args: {
		diagram: timelineFixture,
	},
} satisfies Meta<typeof GenerationWorkspace>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Ready: Story = {};

export const SameDayIncident: Story = {
	args: { diagram: scenarioDiagram(timelineScenarios, "checkout-outage-timeline-v2") },
};

export const MixedPrecision: Story = {
	args: { diagram: scenarioDiagram(timelineScenarios, "company-history-timeline-v2") },
};

export const UnevenGaps: Story = {
	args: { diagram: scenarioDiagram(timelineScenarios, "library-releases-timeline-v2") },
};

export const PhasesAndToday: Story = {
	args: { diagram: scenarioDiagram(timelineScenarios, "launch-phases-timeline-v2") },
};

export const Lanes: Story = {
	args: { diagram: scenarioDiagram(timelineScenarios, "launch-workstreams-timeline-v2") },
};

export const DenseMission: Story = {
	args: { diagram: scenarioDiagram(timelineScenarios, "lunar-mission-timeline-v2") },
};

export const LongChronology: Story = {
	args: {
		diagram: parseTimelineDiagram({
			...timelineFixture,
			events: Array.from({ length: 24 }, (_, index) => ({
				id: `phase-${index}`,
				label: `Project milestone ${index + 1}`,
				order: index,
				description: "A concise milestone description.",
			})),
		}).pipe(Result.getOrThrow),
	},
};
