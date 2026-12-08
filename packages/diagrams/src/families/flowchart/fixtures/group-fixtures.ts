// Maintained fixture literals/factories are trusted: invalid fixture data is a startup defect, not user input.
import { Result } from "effect";
import { parseFlowchartDiagram } from "../document/diagram-validation";
import expenseApprovalByTeam from "./groups/expense-approval-by-team";
import expenseApprovalResubmit from "./groups/expense-approval-resubmit";
import fiveTeamRow from "./groups/five-team-row";
import groupedApproval from "./groups/grouped-approval";
import manyGroups from "./groups/many-groups";
import mixedMembership from "./groups/mixed-membership";
import mixedMembershipRow from "./groups/mixed-membership-row";
import scatteredMembers from "./groups/scattered-members";
import singleGroup from "./groups/single-group";
import threeZoneService from "./groups/three-zone-service";

function flowchart(fixture: object, direction: "LR" | "TB" = "TB") {
	return parseFlowchartDiagram({
		...fixture,
		type: "flowchart",
		layout: { direction, edgeRouting: "orthogonal" },
	}).pipe(Result.getOrThrow);
}

export const groupFixtures = {
	"grouped-approval": flowchart(groupedApproval),
	"three-zone-service": flowchart(threeZoneService, "LR"),
	"mixed-membership": flowchart(mixedMembership),
	"scattered-members": flowchart(scatteredMembers),
	"many-groups": flowchart(manyGroups),
	"single-group": flowchart(singleGroup),
	"expense-approval-by-team": flowchart(expenseApprovalByTeam, "LR"),
	"expense-approval-resubmit": flowchart(expenseApprovalResubmit, "LR"),
	"mixed-membership-row": flowchart(mixedMembershipRow, "LR"),
	"five-team-row": flowchart(fiveTeamRow, "LR"),
};
