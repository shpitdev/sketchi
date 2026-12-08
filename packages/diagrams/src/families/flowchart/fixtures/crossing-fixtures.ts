// Maintained fixture literals/factories are trusted: invalid fixture data is a startup defect, not user input.
import { Result } from "effect";
import { parseFlowchartDiagram } from "../document/diagram-validation";
import contentModeration from "./crossings/content-moderation";
import groupedExpenseApproval from "./crossings/grouped-expense-approval";
import incidentEscalation from "./crossings/incident-escalation";
import incidentEscalationBridge from "./crossings/incident-escalation-bridge";
import incidentEscalationEarlyBridge from "./crossings/incident-escalation-early-bridge";
import incidentEscalationMonitoringMerge from "./crossings/incident-escalation-monitoring-merge";
import incidentEscalationSharedResolve from "./crossings/incident-escalation-shared-resolve";
import incidentResponseProviderLoop from "./crossings/incident-response-provider-loop";
import patientIntakeMergeCrossing from "./crossings/patient-intake-merge-crossing";
import patientIntakeMergeDetour from "./crossings/patient-intake-merge-detour";
import patientIntakeMergeLong from "./crossings/patient-intake-merge-long";
import patientIntakeScheduling from "./crossings/patient-intake-scheduling";
import procurementVendorApproval from "./crossings/procurement-vendor-approval";
import procurementVendorApprovalLegal from "./crossings/procurement-vendor-approval-legal";
import restaurantWaitlist from "./crossings/restaurant-waitlist";
import restaurantWaitlistRecheck from "./crossings/restaurant-waitlist-recheck";
import restaurantWaitlistTableReady from "./crossings/restaurant-waitlist-table-ready";
import subscriptionRenewalDunning from "./crossings/subscription-renewal-dunning";
import subscriptionRenewalGrace from "./crossings/subscription-renewal-grace";

function flowchart(fixture: object) {
	return parseFlowchartDiagram({
		...fixture,
		type: "flowchart",
		layout: { direction: "TB", edgeRouting: "orthogonal" },
	}).pipe(Result.getOrThrow);
}

/**
 * Generated flowcharts whose layouts drew avoidable crossings: long branches
 * that skip ranks, nested loops on one side, two arrivals that swap at their
 * target, a branch that ran tangent to a terminal it passed, and branches
 * merging into one end that crossed or wound round to its far side.
 */
export const crossingFixtures = {
	"incident-escalation": flowchart(incidentEscalation),
	"incident-escalation-bridge": flowchart(incidentEscalationBridge),
	"incident-escalation-early-bridge": flowchart(incidentEscalationEarlyBridge),
	"incident-escalation-shared-resolve": flowchart(incidentEscalationSharedResolve),
	"incident-escalation-monitoring-merge": flowchart(incidentEscalationMonitoringMerge),
	"subscription-renewal-dunning": flowchart(subscriptionRenewalDunning),
	"subscription-renewal-grace": flowchart(subscriptionRenewalGrace),
	"patient-intake-scheduling": flowchart(patientIntakeScheduling),
	"patient-intake-merge-detour": flowchart(patientIntakeMergeDetour),
	"patient-intake-merge-crossing": flowchart(patientIntakeMergeCrossing),
	"patient-intake-merge-long": flowchart(patientIntakeMergeLong),
	"procurement-vendor-approval": flowchart(procurementVendorApproval),
	"procurement-vendor-approval-legal": flowchart(procurementVendorApprovalLegal),
	"restaurant-waitlist": flowchart(restaurantWaitlist),
	"restaurant-waitlist-recheck": flowchart(restaurantWaitlistRecheck),
	"restaurant-waitlist-table-ready": flowchart(restaurantWaitlistTableReady),
	"incident-response-provider-loop": flowchart(incidentResponseProviderLoop),
	"grouped-expense-approval": flowchart(groupedExpenseApproval),
	"content-moderation": flowchart(contentModeration),
};
