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

/**
 * Architecture flowcharts with nested zones and infrastructure shapes: an AWS
 * three-tier app, a Kubernetes cluster, a hybrid on-prem and cloud setup, and
 * flat zones that only name their kind. Every node must sit in its zone, every
 * zone inside its parent and apart from its siblings, and edges must cross
 * zone outlines without running along them.
 */
export const zoneFixtures = {
	"aws-three-tier": flowchart(awsThreeTier),
	"kubernetes-cluster": flowchart(kubernetesCluster, "TB"),
	"hybrid-cloud": flowchart(hybridCloud),
	"kinded-flat": flowchart(kindedFlat, "TB"),
	"hybrid-cloud-labeled": flowchart(hybridCloudLabeled),
};

/**
 * The AWS three-tier app with short labels and each technology in a node
 * description, which draws as a subtitle under the label; its database carries
 * a logo too.
 */
export const describedArchitectureFlowchart = flowchart(awsThreeTierDescribed);

/**
 * The hybrid setup asked for left to right, whose cloud a top-level wrap hung
 * under the data center, as a generated sample drew it. Its logo needs an
 * embedded asset to export.
 */
export const leftToRightHybridFlowchart = flowchart(hybridCloudLeftToRight);

/**
 * A web request asked for left to right across the public internet, a DMZ and
 * a private subnet, as generated samples drew it: a wrap hung one zone under
 * another though the request passes from each to the next along the row.
 */
export const requestPathFlowcharts = {
	"three-zone-request-path": flowchart(threeZoneRequestPath),
	"three-zone-request-path-cached": flowchart(threeZoneRequestPathCached),
	"three-zone-request-path-hit": flowchart(threeZoneRequestPathHit),
};
