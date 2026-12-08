import { familyForType } from "@sketchi/diagrams/family-registry";
import { type Meta, type StoryObj } from "@storybook/react-vite";

import { crossingFixtures } from "@sketchi/diagrams/families/flowchart/fixtures/crossing-fixtures";
import { pharmaBatchDispositionFlowchart } from "@sketchi/diagrams/families/flowchart/fixtures";
import { groupFixtures } from "@sketchi/diagrams/families/flowchart/fixtures/group-fixtures";
import { laneFixtures } from "@sketchi/diagrams/families/flowchart/fixtures/lane-fixtures";
import {
	leftToRightIncidentFlowchart,
	routingFixtures,
} from "@sketchi/diagrams/families/flowchart/fixtures/routing-fixtures";
import {
	describedArchitectureFlowchart,
	leftToRightHybridFlowchart,
	requestPathFlowcharts,
	zoneFixtures,
} from "@sketchi/diagrams/families/flowchart/fixtures/zone-fixtures";

import { GenerationWorkspace } from "./generation-workspace";

const flowchartFixture = familyForType("flowchart").fixture;

const meta = {
	title: "Diagram Types/Flowchart",
	component: GenerationWorkspace,
	args: {
		diagram: flowchartFixture,
	},
} satisfies Meta<typeof GenerationWorkspace>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Ready: Story = {};

export const PharmaBatchDisposition: Story = {
	args: {
		diagram: pharmaBatchDispositionFlowchart,
	},
};

export const GroupedApproval: Story = {
	args: { diagram: groupFixtures["grouped-approval"] },
};

export const GroupedThreeZoneService: Story = {
	args: { diagram: groupFixtures["three-zone-service"] },
};

export const GroupedMixedMembership: Story = {
	args: { diagram: groupFixtures["mixed-membership"] },
};

export const GroupedRowWrapped: Story = {
	args: { diagram: groupFixtures["expense-approval-by-team"] },
};

export const SwimlaneOrderFulfilment: Story = {
	args: { diagram: laneFixtures["order-fulfilment"] },
};

export const SwimlaneHiring: Story = {
	args: { diagram: laneFixtures.hiring },
};

export const SwimlaneIncidentResponse: Story = {
	args: { diagram: laneFixtures["incident-response"] },
};

export const ZonesAwsThreeTier: Story = {
	args: { diagram: zoneFixtures["aws-three-tier"] },
};

export const ZonesAwsThreeTierDescribed: Story = {
	args: { diagram: describedArchitectureFlowchart },
};

export const ZonesKubernetesCluster: Story = {
	args: { diagram: zoneFixtures["kubernetes-cluster"] },
};

export const ZonesHybridCloud: Story = {
	args: { diagram: zoneFixtures["hybrid-cloud"] },
};

export const ZonesHybridCloudLeftToRight: Story = {
	args: { diagram: leftToRightHybridFlowchart },
};

export const ZonesThreeZoneRequestPath: Story = {
	args: { diagram: requestPathFlowcharts["three-zone-request-path"] },
};

export const ZonesThreeZoneRequestPathCached: Story = {
	args: { diagram: requestPathFlowcharts["three-zone-request-path-cached"] },
};

export const RoutingContentModeration: Story = {
	args: { diagram: routingFixtures["content-moderation"] },
};

export const RoutingDataImportValidation: Story = {
	args: { diagram: routingFixtures["data-import-validation"] },
};

export const RoutingIncidentEscalation: Story = {
	args: { diagram: routingFixtures["incident-escalation"] },
};

export const RoutingIncidentEscalationLeftToRight: Story = {
	args: { diagram: leftToRightIncidentFlowchart },
};

export const RoutingInvoiceApproval: Story = {
	args: { diagram: routingFixtures["invoice-approval"] },
};

export const RoutingLoanApplicationUnderwriting: Story = {
	args: { diagram: routingFixtures["loan-application-underwriting"] },
};

export const RoutingPatientIntakeScheduling: Story = {
	args: { diagram: routingFixtures["patient-intake-scheduling"] },
};

export const RoutingPharmaBatchDisposition: Story = {
	args: { diagram: routingFixtures["pharma-batch-disposition"] },
};

export const RoutingWarehouseReorder: Story = {
	args: { diagram: routingFixtures["warehouse-reorder"] },
};

export const CrossingsWaitlistTableReady: Story = {
	args: { diagram: crossingFixtures["restaurant-waitlist-table-ready"] },
};

export const CrossingsIncidentProviderLoop: Story = {
	args: { diagram: crossingFixtures["incident-response-provider-loop"] },
};

const curved = <Diagram extends { layout: object }>(diagram: Diagram): Diagram => ({
	...diagram,
	layout: { ...diagram.layout, edgeRouting: "curved" },
});

export const CurvedIncidentEscalation: Story = {
	args: { diagram: curved(routingFixtures["incident-escalation"]) },
};

export const CurvedIncidentEscalationLeftToRight: Story = {
	args: { diagram: curved(leftToRightIncidentFlowchart) },
};

export const CurvedZonesKubernetesCluster: Story = {
	args: { diagram: curved(zoneFixtures["kubernetes-cluster"]) },
};

export const CurvedWaitlistTableReady: Story = {
	args: { diagram: curved(crossingFixtures["restaurant-waitlist-table-ready"]) },
};
