import { type FlowchartValidationIssue } from "../document/diagram-schemas";

export interface RequestedWorkflow {
	readonly noExit: boolean;
}

const DRAWING = "(?:flow[- ]?)?(?:chart|diagram|map|graph)";
const WORKFLOW = `(?:work[- ]?flow|process)(?:\\s+${DRAWING})?`;
const FIRST_KIND = new RegExp(
	[
		`(?<other>\\b(?:not|isn['’]t|aren['’]t|rather than|instead of)\\s+(?:an?\\s+)?(?:work[- ]?flow|process)|\\bcomponents\\b|\\bcomponent (?:diagram|exchange)|\\barchitecture\\b|\\bservices\\b|\\bcommunicat(?:e|ion relationships)\\b|\\b(?:sequence|class|state|venn|er) diagram|\\bstate machine|\\bmind ?map|\\btimeline|\\bgantt|\\bjourney)`,
		`(?<workflow>(?:^|\\b(?:draw|make|create|show|an?|the|this|our|my|your|their)\\b)\\s*(?:(?!(?:to|and|from|with|of|between|as)\\b)[\\w-]+\\s+){0,3}?${WORKFLOW}(?=\\s*(?:$|[.,:;!?()\\n]|(?:with|without|of|for|to|from|where|in|has|is|that|which|never|loops|using|showing|called|as|between)\\b))|\\bwork[- ]?flow\\s+${DRAWING}\\b)`,
	].join("|"),
	"iu",
);

const EXIT = "(?:exit|end|way out)(?=\\s*(?:$|[.,;:!?)\\n]))";
const NO_EXIT = new RegExp(
	[
		`(?<!\\b(?:if|when|unless|whether)\\s+(?:the\\s+|this\\s+)?)\\b(?:${WORKFLOW}|it|this)\\s+(?:(?:that|which)\\s+)?(?:(?:has|should have|must have)\\s+no\\s+${EXIT}|never\\s+ends(?=\\s*(?:$|[.,;:!?)\\n])))`,
		`\\b${WORKFLOW}\\b(?:(?!\\b(?:where|if|when|unless)\\b)[^.;!?\\n])*?(?<!\\b(?:step|node)\\s+)(?:(?:,|\\band|\\bwith)\\s+no|\\bwithout\\s+an?)\\s+${EXIT}`,
	].join("|"),
	"iu",
);
const ADDS_STEP = /(?<!\bnot\s+|n['’]t\s+)\badd\s+(?:an?|one)\b/iu;
const TRY_AGAIN =
	/^\W*(?:please\s+)?(?:retry|redo|try|draw|do)(?:\s+(?:it|that|this))?(?:\s+(?:again|anyway))?(?:\s+please)?\W*$/iu;

export function requestedWorkflow(messages: readonly string[]): RequestedWorkflow | undefined {
	let workflow = false;
	let noExit = false;
	for (const message of messages) {
		const kind = FIRST_KIND.exec(message)?.groups;
		if (kind) workflow = kind["workflow"] !== undefined;
		if (!TRY_AGAIN.test(message)) noExit = NO_EXIT.test(message) && !ADDS_STEP.test(message);
	}
	return workflow ? { noExit } : undefined;
}

export function drawnAsRequested<Document extends object>(
	requested: RequestedWorkflow | undefined,
	document: Document & { readonly depicts?: unknown },
): Document | Omit<Document, "depicts"> {
	if (!requested || document.depicts === undefined) return document;
	const { depicts: _depicts, ...workflow } = document;
	return workflow;
}

export const NO_EXIT_ISSUE: FlowchartValidationIssue = {
	code: "nonterminating_node",
	message:
		"The request describes a workflow with no exit, and a workflow needs a step where the work ends.",
	ref: { kind: "diagram" },
	hint: "Do not add an exit the user did not ask for or draw it another way. Tell the user, and ask which step ends the work.",
};

export const SUBSTITUTE_ISSUE: FlowchartValidationIssue = {
	...NO_EXIT_ISSUE,
	message: "The request asks for a workflow, so another kind of diagram cannot replace it.",
	hint: "Fix the workflow flowchart, or tell the user which loop needs a way out.",
};
