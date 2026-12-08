// @effect-diagnostics schemaSync:off -- Decode an authored fixture synchronously so invalid test input fails at setup.
// Maintained fixture literals/factories are trusted: invalid fixture data is a startup defect, not user input.
import { Result } from "effect";
import { parseFlowchartDiagram } from "../document/diagram-validation";
import hiring from "./lanes/hiring";
import incidentResponse from "./lanes/incident-response";
import incidentResponseShortLabels from "./lanes/incident-response-short-labels";
import orderFulfilment from "./lanes/order-fulfilment";
import singleLane from "./lanes/single-lane";
import skipLanes from "./lanes/skip-lanes";

function flowchart(fixture: object, direction: "LR" | "TB" = "LR") {
	return parseFlowchartDiagram({
		...fixture,
		type: "flowchart",
		layout: { direction, edgeRouting: "orthogonal" },
	}).pipe(Result.getOrThrow);
}

/**
 * Swimlane flowcharts: handoffs between neighboring lanes, a loop back across
 * lanes, handoffs that skip a lane, parallel steps in one lane, a single
 * lane, and a row whose short labels leave it long for its breadth. Every step
 * must sit in its lane, lanes in declared order, and edges cross lane
 * boundaries without running along them.
 */
export const laneFixtures = {
	"order-fulfilment": flowchart(orderFulfilment),
	hiring: flowchart(hiring, "TB"),
	"incident-response": flowchart(incidentResponse),
	"incident-response-short-labels": flowchart(incidentResponseShortLabels),
	"skip-lanes": flowchart(skipLanes),
	"single-lane": flowchart(singleLane, "TB"),
};
