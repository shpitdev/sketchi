import { familyForType } from "@sketchi/diagrams/family-registry";
import { type Meta, type StoryObj } from "@storybook/react-vite";
import { Result } from "effect";

import { chartScenarios } from "@sketchi/diagram-scenarios";
import { parseChartDiagram } from "@sketchi/diagrams/families/chart/document";

import { GenerationWorkspace } from "./generation-workspace";
import { scenarioDiagram } from "./scenario";

const chartFixture = familyForType("chart").fixture;

const meta = {
	title: "Diagram Types/Chart",
	component: GenerationWorkspace,
	args: {
		diagram: chartFixture,
	},
} satisfies Meta<typeof GenerationWorkspace>;

export default meta;

type Story = StoryObj<typeof meta>;

export const GroupedBars: Story = {};

export const StackedBars: Story = {
	args: { diagram: scenarioDiagram(chartScenarios, "support-tickets-stacked-bar-chart") },
};

export const NegativeBars: Story = {
	args: { diagram: scenarioDiagram(chartScenarios, "net-income-bar-chart") },
};

export const LongCategoryNames: Story = {
	args: { diagram: scenarioDiagram(chartScenarios, "product-line-revenue-bar-chart") },
};

export const MultiSeriesLine: Story = {
	args: { diagram: scenarioDiagram(chartScenarios, "weekly-active-users-line-chart") },
};

export const LineAcrossZero: Story = {
	args: { diagram: scenarioDiagram(chartScenarios, "temperature-anomaly-line-chart") },
};

export const PieWithTinySlices: Story = {
	args: { diagram: scenarioDiagram(chartScenarios, "cloud-spend-pie-chart") },
};

export const Donut: Story = {
	args: { diagram: scenarioDiagram(chartScenarios, "traffic-sources-donut-chart") },
};

export const DenseLine: Story = {
	args: {
		diagram: parseChartDiagram({
			id: "dense-line",
			title: "Monthly active teams",
			type: "chart",
			kind: "line",
			categories: Array.from({ length: 20 }, (_, index) => `Month ${index + 1}`),
			series: [
				{
					name: "Teams",
					values: Array.from({ length: 20 }, (_, index) => 40 + ((index * 37) % 23)),
				},
				{
					name: "Seats",
					values: Array.from({ length: 20 }, (_, index) => 30 + ((index * 17) % 29)),
				},
			],
		}).pipe(Result.getOrThrow),
	},
};
