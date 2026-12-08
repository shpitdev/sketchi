export const FLOWCHART_COVERAGE_CODES = [
	"quoted_text_missing",
	"flowchart_connection_missing",
	"flowchart_return_step_missing",
	"flowchart_check_step_missing",
	"flowchart_step_borrowed",
	"flowchart_step_split",
	"flowchart_container_missing",
	"flowchart_containment_wrong",
	"flowchart_containment_unstated",
	"flowchart_zone_merged",
] as const;

export type FlowchartCoverageCode = Exclude<
	(typeof FLOWCHART_COVERAGE_CODES)[number],
	"quoted_text_missing"
>;
