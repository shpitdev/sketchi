// @effect-diagnostics schemaSync:off -- Decode an authored fixture synchronously so invalid test input fails at setup.
// Maintained fixture literals/factories are trusted: invalid fixture data is a startup defect, not user input.
import { Result } from "effect";
import { parseFlowchartDiagram } from "../document/diagram-validation";
import awsThreeTier from "./zones/aws-three-tier";
import awsThreeTierDescribed from "./zones/aws-three-tier-described";
import hybridCloud from "./zones/hybrid-cloud";
import hybridCloudLabeled from "./zones/hybrid-cloud-labeled";
import hybridCloudLeftToRight from "./zones/hybrid-cloud-left-to-right";
import kindedFlat from "./zones/kinded-flat";
import kubernetesCluster from "./zones/kubernetes-cluster";
import threeZoneRequestPath from "./zones/three-zone-request-path";
import threeZoneRequestPathCached from "./zones/three-zone-request-path-cached";
import threeZoneRequestPathHit from "./zones/three-zone-request-path-hit";

function flowchart(fixture: object, direction: "LR" | "TB" = "LR") {
	return parseFlowchartDiagram({
		...fixture,
		type: "flowchart",
		layout: { direction, edgeRouting: "orthogonal" },
	}).pipe(Result.getOrThrow);
}

export const zoneFixtures = {
	"aws-three-tier": flowchart(awsThreeTier),
	"kubernetes-cluster": flowchart(kubernetesCluster, "TB"),
	"hybrid-cloud": flowchart(hybridCloud),
	"kinded-flat": flowchart(kindedFlat, "TB"),
	"hybrid-cloud-labeled": flowchart(hybridCloudLabeled),
};

export const describedArchitectureFlowchart = flowchart(awsThreeTierDescribed);

export const leftToRightHybridFlowchart = flowchart(hybridCloudLeftToRight);

export const requestPathFlowcharts = {
	"three-zone-request-path": flowchart(threeZoneRequestPath),
	"three-zone-request-path-cached": flowchart(threeZoneRequestPathCached),
	"three-zone-request-path-hit": flowchart(threeZoneRequestPathHit),
};
