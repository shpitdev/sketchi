import {
	type CoverageIssue,
	holds,
	listed,
	normalized,
	quoteList,
	stems,
	words,
} from "../../request-coverage";
import type { FlowchartEdge, FlowchartNode } from "../document/diagram-schemas";
import type { FlowchartCoverageCode } from "./coverage-codes";
import { ARROW, AUXILIARY, CONDITION, NEGATED_ACTION } from "./request-phrases";

/** A clause that goes back to an earlier step: "checks again", "loops back to", "repeat the review". */
const RETURNS = /\b(?:again|back\s+to|loops?\s+back|returns?\s+to|repeats?)\b/iu;
/** The condition that ends a repeat: "until done", "while pending". */
const LOOP_CONDITION = /\s*\b(?:until|till|unless|while|as long as|if|when|once)\b.*$/iu;

/**
 * Actions a request states on the way back to an earlier step ("not ready keeps waiting and
 * checks again") that no node on a loop shows. Words a decision already shows are the branch's
 * condition, not its action. Arrow chains are left to the connection check.
 */
function returnActions(
	request: string,
	nodes: readonly FlowchartNode[],
	edges: readonly FlowchartEdge[],
): string[] {
	const ids = nodes.map((node) => node.id);
	const labelStems = nodes.map((node) => new Set(stems(node.label)));
	const decisionStems = new Set(
		nodes.flatMap((node, index) =>
			node.kind === "decision" ? [...(labelStems[index] ?? [])] : [],
		),
	);
	const successors = new Map<string, string[]>();
	for (const edge of edges) {
		const source = edge.source;
		successors.set(source, [...(successors.get(source) ?? []), edge.target]);
	}
	const reaches = (from: string, to: string) => {
		const seen = new Set<string>();
		const pending = [...(successors.get(from) ?? [])];
		while (pending.length > 0) {
			const id = pending.pop() ?? "";
			if (id === to) return true;
			if (seen.has(id)) continue;
			seen.add(id);
			pending.push(...(successors.get(id) ?? []));
		}
		return false;
	};
	const onLoop = new Set(ids.filter((id) => reaches(id, id)));
	const missing: string[] = [];
	for (const line of request.split("\n")) {
		if (ARROW.test(line)) continue;
		for (const sentence of line.split(/[.!?;]/u)) {
			const conjuncts = sentence
				.split(/,|\b(?:and|then|but)\b/iu)
				.map((part) => part.trim())
				.filter(Boolean);
			const back = conjuncts.findIndex((part) => RETURNS.test(part));
			const action = conjuncts[back - 1];
			const repeat = conjuncts[back] ?? "";
			// A forbidden action is no step to draw, and a stated condition is no action.
			if (
				back < 1 ||
				action === undefined ||
				CONDITION.test(action) ||
				NEGATED_ACTION.test(action) ||
				NEGATED_ACTION.test(repeat)
			)
				continue;
			// "repeat Check status until done" repeats Check status; "until done" is when it stops.
			const repeated = new Set(stems(repeat.replace(LOOP_CONDITION, "")));
			const repeatedStep = [...repeated].filter(
				(word) => !AUXILIARY.has(word) && !RETURNS.test(word) && !/^(?:loop|back)$/u.test(word),
			);
			const wanted = stems(action).filter(
				(word) => !AUXILIARY.has(word) && !holds(decisionStems, word) && !holds(repeated, word),
			);
			if (wanted.length === 0) continue;
			const shown = nodes.some((node, index) => {
				if (node.kind === "decision") return false;
				if (!wanted.some((word) => holds(labelStems[index] ?? new Set(), word))) return false;
				const id = node.id;
				// An unrolled repeat draws the action just before a node for the step it repeats.
				const leadsToRepeat =
					repeatedStep.length > 0 &&
					(successors.get(id) ?? []).some((next) => {
						const stemsOfNext = labelStems[ids.indexOf(next)] ?? new Set();
						return repeatedStep.every((word) => holds(stemsOfNext, word));
					});
				return onLoop.size === 0 || onLoop.has(id) || leadsToRepeat;
			});
			if (!shown) missing.push(action);
		}
	}
	return [...new Set(missing)];
}

/** A label word that names a check: "Verify", "verification", "Check", "validated". */
const CHECK_WORD = /^(?:check|verif|validat|inspect|audit)/u;
/**
 * A verification stated as an action: "verify the badge", "validate the payload". "check the
 * cache" often names only the decision that follows ("On a hit, …"), so only its passive form,
 * "stock is checked", states a step.
 */
const ACTIVE_CHECK =
	/\b(?:verify|verifies|verifying|validate|validates|validating|inspect|inspects|inspecting|audit|audits|auditing)\s+([^,.;:!?()\n]+)/giu;
/** A check stated of its object: "the badge is verified", "stock is checked". */
const PASSIVE_CHECK =
	/([^,.;:!?()\n]+?)\s+(?:is|are|gets?|was|were)\s+(?:(?:then|first|also|now)\s+)?(?:checked|verified|validated|inspected|audited)\b([^,.;:!?()\n]*)/giu;
/** Where a check's object ends: the next clause, step or qualifier. */
const OBJECT_END =
	/\s+(?:and|or|then|before|after|to|for|with|if|when|until|so|against|by|while|once|but|on|in|at)\b.*$/iu;
/** An object that states the result ("the payment is authorized"): the check is that decision alone. */
const STATES_RESULT = /\b(?:is|are|was|were|has|have|can|will|whether|if|that)\b/iu;

/**
 * Checks a request states as a step of their own ("verify the badge", "stock is checked") that
 * the diagram folds into the decision reading their result ("Verify badge?", "Stock low?"): a
 * decision names the checked thing, and no other node does with a check word or right before it.
 * "check whether X" states only that decision.
 */
function foldedChecks(
	request: string,
	nodes: readonly FlowchartNode[],
	edges: readonly FlowchartEdge[],
): string[] {
	const stated: { readonly phrase: string; readonly object: string[] }[] = [];
	const objectStems = (phrase: string) =>
		stems(phrase.replace(OBJECT_END, "")).filter(
			(word) => word.length >= 3 && !AUXILIARY.has(word),
		);
	for (const sentence of request.split(/[.!?;\n]/u)) {
		if (NEGATED_ACTION.test(sentence)) continue;
		for (const match of sentence.matchAll(ACTIVE_CHECK)) {
			const object = (match[1] ?? "").replace(/^\s*for\s+/iu, "").replace(OBJECT_END, "");
			if (/^\s*(?:whether|if|that|to\s+see)\b/iu.test(match[1] ?? "") || STATES_RESULT.test(object))
				continue;
			stated.push({ phrase: match[0].replace(OBJECT_END, "").trim(), object: objectStems(object) });
		}
		for (const match of sentence.matchAll(PASSIVE_CHECK)) {
			if (/^\s*(?:for\s+)?(?:whether|if|that)\b/iu.test(match[2] ?? "")) continue;
			// "an order is placed and the badge is verified": the subject is the last phrase. In
			// "if the badge is verified, open the door" the check is the condition, not a step.
			const parts = (match[1] ?? "").split(
				/(,|\b(?:and|then|but|or|once|after|before|when|whenever|if|unless|until|while|whether)\b)/iu,
			);
			if (CONDITION.test(parts.at(-2) ?? "") || /\bwhether\b/iu.test(parts.at(-2) ?? "")) continue;
			const subject = parts.at(-1) ?? "";
			stated.push({
				phrase: `${subject.trim()} ${match[0]
					.slice((match[1] ?? "").length)
					.replace(OBJECT_END, "")
					.trim()}`,
				object: objectStems(subject).slice(-3),
			});
		}
	}
	const ids = nodes.map((node) => node.id);
	const labelStems = nodes.map((node) => [...new Set(stems(node.label))]);
	// "availability" and "Available?" name one thing: words that share their first six letters.
	const names = (index: number, word: string) =>
		(labelStems[index] ?? []).some(
			(other) => holds(new Set([other]), word) || sharedPrefix(other, word) >= 6,
		);
	const decision = (index: number) =>
		nodes[index]?.kind === "decision" || (nodes[index]?.label ?? "").trim().endsWith("?");
	const folded: string[] = [];
	for (const { phrase, object } of stated) {
		if (object.length === 0) continue;
		const decisions = new Set(
			nodes.flatMap((_, index) =>
				decision(index) && object.every((word) => names(index, word)) ? [ids[index] ?? ""] : [],
			),
		);
		if (decisions.size === 0) continue;
		const before = new Set(
			edges.flatMap((edge) => (decisions.has(edge.target) ? [edge.source] : [])),
		);
		// The check as a node: a check word on the checked thing, or a step on it right before.
		const shown = nodes.some(
			(node, index) =>
				!decision(index) &&
				object.some((word) => names(index, word)) &&
				(before.has(ids[index] ?? "") || words(node.label).some((word) => CHECK_WORD.test(word))),
		);
		if (!shown) folded.push(phrase);
	}
	return [...new Set(folded)];
}

/** How many leading letters two words share. */
function sharedPrefix(left: string, right: string): number {
	let index = 0;
	while (index < left.length && index < right.length && left[index] === right[index]) index += 1;
	return index;
}

/** Branches a request lists as sharing a step: "retry and fallback paths both log the attempt". */
const SHARED_BY =
	/^\s*(.+?\s+and\s+.+?)\s+(?:(?:paths?|branches?|routes?|cases?)\s+)?(?:both|each|all)\s+(.+)$/iu;

interface StepGraph {
	readonly nodes: readonly FlowchartNode[];
	readonly ids: readonly string[];
	readonly targets: ReadonlyMap<string, readonly string[]>;
	readonly sources: ReadonlyMap<string, readonly string[]>;
}

interface SharedStep {
	readonly sentence: string;
	readonly givenIds: ReadonlySet<string>;
	readonly step: ReadonlySet<string>;
}

interface Borrowing extends SharedStep {
	readonly graph: StepGraph;
	readonly request: string;
	readonly givenWords: ReadonlySet<string>;
	readonly stepWords: readonly string[];
	readonly listedPath: ReadonlySet<string>;
}

interface BorrowedStep {
	readonly step: string;
	readonly given: string[];
	readonly borrowers: string[];
	/** The arrows a fix removes: each borrower's into the step, and on from a copy only it reaches. */
	readonly arrows: readonly (readonly [string, string])[];
}

function stepGraph(nodes: readonly FlowchartNode[], edges: readonly FlowchartEdge[]): StepGraph {
	const targets = new Map<string, string[]>();
	for (const edge of edges) {
		const source = edge.source;
		targets.set(source, [...(targets.get(source) ?? []), edge.target]);
	}
	const sources = new Map<string, string[]>();
	for (const [source, next] of targets) {
		for (const target of next) {
			const parents = sources.get(target);
			if (parents) parents.push(source);
			else sources.set(target, [source]);
		}
	}
	return { nodes, ids: nodes.map((node) => node.id), targets, sources };
}

function sharedStep(
	graph: StepGraph,
	sentence: string,
	matchNode: (item: string) => number | undefined,
): SharedStep | undefined {
	const { nodes, ids } = graph;
	const shared = SHARED_BY.exec(sentence);
	if (!shared || NEGATED_ACTION.test(sentence)) return undefined;
	const items = (shared[1] ?? "")
		.split(/\s*,\s*(?:and\s+)?|\s+and\s+/iu)
		.map((item) => item.replace(/^(?:the|both)\s+/iu, "").trim())
		.filter(Boolean);
	const given = items.map(matchNode);
	if (items.length < 2 || given.some((index) => index === undefined)) return undefined;
	const givenIds = new Set(given.map((index) => ids[index ?? -1] ?? ""));
	// The step: the nodes the rest names in full, the longest such label, every copy of it.
	const said = new Set(stems(shared[2] ?? ""));
	const named = nodes.flatMap((node, index) => {
		const wanted = stems(node.label);
		return wanted.length > 0 &&
			!givenIds.has(ids[index] ?? "") &&
			wanted.every((word) => holds(said, word))
			? [{ index, size: wanted.length, label: normalized(node.label) }]
			: [];
	});
	const size = Math.max(0, ...named.map((entry) => entry.size));
	const label = named.find((entry) => entry.size === size)?.label;
	const step = new Set(
		named.flatMap((entry) => (entry.label === label ? [ids[entry.index] ?? ""] : [])),
	);
	return step.size === 0 ? undefined : { sentence, givenIds, step };
}

// What the listed branches reach on their way to the step: a sibling that merges into it
// shares their path rather than borrowing the step.
function listedPathOf(graph: StepGraph, shared: SharedStep): Set<string> {
	const listedPath = new Set<string>(shared.givenIds);
	for (const queue = [...shared.givenIds]; queue.length > 0;) {
		for (const next of graph.targets.get(queue.pop() ?? "") ?? []) {
			if (shared.step.has(next) || listedPath.has(next)) continue;
			listedPath.add(next);
			queue.push(next);
		}
	}
	return listedPath;
}

function borrowingOf(request: string, graph: StepGraph, shared: SharedStep): Borrowing {
	const { nodes, ids } = graph;
	return {
		...shared,
		graph,
		request,
		givenWords: new Set(
			[...shared.givenIds].flatMap((id) => stems(nodes[ids.indexOf(id)]?.label ?? "")),
		),
		stepWords: stems(nodes[ids.indexOf([...shared.step][0] ?? "")]?.label ?? ""),
		listedPath: listedPathOf(graph, shared),
	};
}

// Another sentence may give the step to a branch too: "production also runs smoke tests"
// names the step in full and a word of that branch no listed branch has.
function statedElsewhere(borrowing: Borrowing, id: string): boolean {
	const { nodes, ids } = borrowing.graph;
	return borrowing.request
		.split(/[.!?;\n]/u)
		.filter((other) => other !== borrowing.sentence)
		.some((other) => {
			const said = new Set(stems(other));
			return (
				borrowing.stepWords.every((word) => holds(said, word)) &&
				stems(nodes[ids.indexOf(id)]?.label ?? "").some(
					(word) =>
						!borrowing.givenWords.has(word) &&
						!borrowing.stepWords.includes(word) &&
						holds(said, word),
				)
			);
		});
}

function isDecision(graph: StepGraph, id: string): boolean {
	const node = graph.nodes[graph.ids.indexOf(id)];
	return node?.kind === "decision" || (node?.label ?? "").trim().endsWith("?");
}

// A choice drawn as a chain of decisions ("Deploy issue?" no to "Code issue?") offers each
// later decision's branches beside the earlier ones.
function branches(borrowing: Borrowing, parent: string, seen: Set<string>): string[] {
	return (borrowing.graph.targets.get(parent) ?? []).flatMap((child) => {
		if (seen.has(child)) return [];
		seen.add(child);
		const chained =
			isDecision(borrowing.graph, child) &&
			!borrowing.givenIds.has(child) &&
			!borrowing.step.has(child);
		return [child, ...(chained ? branches(borrowing, child, seen) : [])];
	});
}

function isPlainStep(borrowing: Borrowing, id: string): boolean {
	return !isDecision(borrowing.graph, id) && !borrowing.givenIds.has(id) && !borrowing.step.has(id);
}

// A branch may start a few plain steps before a listed one ("Deploy issue" then "Roll back"),
// and a sibling may run a few plain steps before it reaches the shared step.
function branchHead(borrowing: Borrowing, id: string): string {
	const { sources, targets } = borrowing.graph;
	let head = id;
	for (let hops = 0; hops < 4; hops += 1) {
		const [parent, ...others] = sources.get(head) ?? [];
		if (
			!parent ||
			others.length > 0 ||
			!isPlainStep(borrowing, parent) ||
			targets.get(parent)?.length !== 1
		)
			break;
		head = parent;
	}
	return head;
}

/** A sibling's own run of plain steps straight into the step, if it shares none of them. */
function runInto(borrowing: Borrowing, id: string): string[] | undefined {
	const run = [id];
	for (let hops = 0; hops < 4; hops += 1) {
		const current = run.at(-1) ?? "";
		if (borrowing.listedPath.has(current)) return undefined;
		const next = borrowing.graph.targets.get(current) ?? [];
		if (next.some((target) => borrowing.step.has(target))) return run;
		const [only, ...others] = next;
		if (!only || others.length > 0 || !isPlainStep(borrowing, only)) return undefined;
		run.push(only);
	}
	return undefined;
}

function borrowersOf(borrowing: Borrowing): Set<string> {
	const borrowers = new Set<string>();
	for (const given of borrowing.givenIds) {
		const head = branchHead(borrowing, given);
		for (const parent of borrowing.graph.sources.get(head) ?? []) {
			for (const child of branches(borrowing, parent, new Set([parent]))) {
				if (
					child === head ||
					borrowing.givenIds.has(child) ||
					borrowing.step.has(child) ||
					child === parent
				)
					continue;
				const run = runInto(borrowing, child);
				// The request may give the step to that branch elsewhere: "Production also runs smoke tests".
				if (run && !run.some((id) => statedElsewhere(borrowing, id)))
					borrowers.add(run.at(-1) ?? child);
			}
		}
	}
	return borrowers;
}

function borrowedStep(borrowing: Borrowing, borrowers: ReadonlySet<string>): BorrowedStep {
	const { nodes, ids, targets } = borrowing.graph;
	const labelOf = (id: string) => nodes[ids.indexOf(id)]?.label ?? "";
	const into = [...borrowers].flatMap((id) =>
		(targets.get(id) ?? []).flatMap((next) =>
			borrowing.step.has(next) ? [[id, next] as const] : [],
		),
	);
	const onlyBorrowed = [...borrowing.step].filter((id) =>
		[...targets].every(([source, next]) => !next.includes(id) || borrowers.has(source)),
	);
	return {
		step: labelOf([...borrowing.step][0] ?? ""),
		given: [...borrowing.givenIds].map(labelOf),
		borrowers: [...borrowers].map(labelOf),
		arrows: [
			...into,
			...onlyBorrowed.flatMap((id) => (targets.get(id) ?? []).map((next) => [id, next] as const)),
		],
	};
}

/**
 * A step the request gives to listed branches ("A and B both check stock") that the diagram also
 * gives a sibling branch the request leaves out: a branch of the same decision, or of a decision
 * chained to it, leads into it through plain steps alone. Each listed branch and the step must
 * name nodes unmistakably.
 */
export function borrowedSteps(
	request: string,
	nodes: readonly FlowchartNode[],
	edges: readonly FlowchartEdge[],
	matchNode: (item: string) => number | undefined,
): BorrowedStep[] {
	const graph = stepGraph(nodes, edges);
	const found: BorrowedStep[] = [];
	for (const sentence of request.split(/[.!?;\n]/u)) {
		const shared = sharedStep(graph, sentence, matchNode);
		if (!shared) continue;
		const borrowing = borrowingOf(request, graph, shared);
		const borrowers = borrowersOf(borrowing);
		if (borrowers.size === 0) continue;
		found.push(borrowedStep(borrowing, borrowers));
	}
	return found;
}

/**
 * A stated step drawn as several nodes of one label where some copies continue and others end
 * there, as when a branch that should rejoin a step gets a dead-end copy of it instead.
 */
function splitSteps(
	request: string,
	nodes: readonly FlowchartNode[],
	edges: readonly FlowchartEdge[],
): { readonly step: string; readonly next: string[] }[] {
	const requested = new Set(stems(request));
	const labelOf = new Map(nodes.map((node) => [node.id, normalized(node.label)]));
	const successors = new Map<string, string[]>();
	for (const edge of edges) {
		const source = edge.source;
		successors.set(source, [...(successors.get(source) ?? []), edge.target]);
	}
	const copies = new Map<string, FlowchartNode[]>();
	for (const node of nodes) {
		const label = normalized(node.label);
		if (!label || node.kind === "decision" || node.label.trim().endsWith("?")) continue;
		copies.set(label, [...(copies.get(label) ?? []), node]);
	}
	const split: { step: string; next: string[] }[] = [];
	for (const [label, drawn] of copies) {
		if (drawn.length < 2) continue;
		const wanted = stems(label);
		if (wanted.length === 0 || !wanted.every((word) => holds(requested, word))) continue;
		const onward = drawn.map((node) =>
			(successors.get(node.id) ?? []).filter((next) => labelOf.get(next) !== label),
		);
		const ends = drawn.filter((node) => (successors.get(node.id) ?? []).length === 0);
		const next = [...new Set(onward.flat())].map(
			(id) => nodes.find((node) => node.id === id)?.label ?? "",
		);
		if (ends.length > 0 && next.length > 0) split.push({ step: drawn[0]?.label ?? "", next });
	}
	return split;
}

export function checkReturnSteps(
	request: string,
	nodes: readonly FlowchartNode[],
	edges: readonly FlowchartEdge[],
	issues: CoverageIssue<FlowchartCoverageCode>[],
): void {
	const unshown = returnActions(request, nodes, edges);
	if (unshown.length > 0) {
		issues.push({
			code: "flowchart_return_step_missing",
			message: `The request states ${quoteList(unshown)} before a step repeats, but no node on that loop shows ${unshown.length === 1 ? "it" : "them"}. Give each such action its own node on the return path, then connect it back to the repeated step.`,
		});
	}
}

export function checkFoldedChecks(
	request: string,
	nodes: readonly FlowchartNode[],
	edges: readonly FlowchartEdge[],
	issues: CoverageIssue<FlowchartCoverageCode>[],
): void {
	const folded = foldedChecks(request, nodes, edges);
	if (folded.length > 0) {
		issues.push({
			code: "flowchart_check_step_missing",
			message: `The request states ${quoteList(folded)} as a step, but the diagram folds ${folded.length === 1 ? "it" : "them"} into a decision. Draw each check as its own process node right before the decision that reads its result.`,
		});
	}
}

export function checkBorrowedSteps(
	request: string,
	nodes: readonly FlowchartNode[],
	edges: readonly FlowchartEdge[],
	match: (item: string) => number | undefined,
	issues: CoverageIssue<FlowchartCoverageCode>[],
): void {
	for (const { step, given, borrowers } of borrowedSteps(request, nodes, edges, match)) {
		issues.push({
			code: "flowchart_step_borrowed",
			message: `The request gives "${step}" to ${listed(given)}, but the diagram also leads ${quoteList(borrowers)} into it. Remove ${borrowers.length === 1 ? "that arrow" : "those arrows"}, and any copy of "${step}" only it reaches, so ${borrowers.length === 1 ? "that step ends its branch" : "each such step ends its branch"} with no new arrow: a branch with no stated next step ends at its last step.`,
		});
	}
}

export function checkSplitSteps(
	request: string,
	nodes: readonly FlowchartNode[],
	edges: readonly FlowchartEdge[],
	issues: CoverageIssue<FlowchartCoverageCode>[],
): void {
	for (const { step, next } of splitSteps(request, nodes, edges)) {
		issues.push({
			code: "flowchart_step_split",
			message: `The diagram draws "${step}" more than once, and only some copies continue to ${quoteList(next)}. If the request means one step, draw it once and point every branch that reaches it at that node; if the copies are different steps, label each with the request's own distinguishing words.`,
		});
	}
}
