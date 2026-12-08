import { familyForType } from "@sketchi/diagrams/family-registry";
import { type Meta, type StoryObj } from "@storybook/react-vite";
import { Result } from "effect";

import { ganttScenarios } from "@sketchi/diagram-scenarios";
import { parseGanttDiagram } from "@sketchi/diagrams/families/gantt/document";

import { GenerationWorkspace } from "./generation-workspace";
import { scenarioDiagram } from "./scenario";

const ganttFixture = familyForType("gantt").fixture;

const meta = {
	title: "Diagram Types/Gantt",
	component: GenerationWorkspace,
	args: {
		diagram: ganttFixture,
	},
} satisfies Meta<typeof GenerationWorkspace>;

export default meta;

type Story = StoryObj<typeof meta>;

export const ReleasePlan: Story = {};

export const AppRelease: Story = {
	args: { diagram: scenarioDiagram(ganttScenarios, "app-release-gantt-v2") },
};

export const PhasesAndToday: Story = {
	args: { diagram: scenarioDiagram(ganttScenarios, "cafe-fit-out-gantt-v2") },
};

export const LongPlan: Story = {
	args: { diagram: scenarioDiagram(ganttScenarios, "data-platform-migration-gantt-v2") },
};

export const MultiYearRoadmap: Story = {
	args: {
		diagram: parseGanttDiagram({
			id: "platform-roadmap",
			title: "Platform roadmap",
			type: "gantt",
			tasks: [
				{
					id: "research",
					label: "Research and discovery with every regional customer advisory board",
					start: "2026-01-05",
					duration: 45,
				},
				{
					id: "core",
					label: "Core platform",
					start: "2026-03-02",
					end: "2026-12-18",
					dependsOn: ["research"],
				},
				{
					id: "beta",
					label: "Public beta",
					start: "2027-01-11",
					milestone: true,
					dependsOn: ["core"],
				},
				{
					id: "scale",
					label: "Scale-out",
					start: "2027-01-11",
					end: "2027-09-30",
					dependsOn: ["beta"],
					progress: 0,
				},
				{
					id: "ga",
					label: "General availability",
					start: "2027-10-04",
					milestone: true,
					dependsOn: ["scale"],
				},
			],
		}).pipe(Result.getOrThrow),
	},
};
