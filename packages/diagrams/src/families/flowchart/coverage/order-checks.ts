import { type CoverageIssue, holds, quoteList, stems } from "../../request-coverage";
import type { FlowchartDiagram, FlowchartEdge, FlowchartNode } from "../document/diagram-schemas";
import type { FlowchartCoverageCode } from "./coverage-codes";
import { ARROW } from "./request-phrases";

/** Ordering negation, not action names such as "Remove item" or "Drop package". */
const NEGATES_ORDER =
	/\b(?:cannot|(?:can|mustn|shouldn|don|doesn|isn|aren|wasn|weren)['’]t|(?:must|should|do|does|is|are|was|were)\s+not|forbidden|never|without|avoid)\b/iu;

const CONTINUES_PATH = /^\s*(?:on\s*)?(?:to|into|onto|through|via)\b/iu;
const BRANCH_ANSWER = /^(?:yes|no|y|n|true|false|ok|pass(?:es|ed)?|fail(?:s|ed)?)[.,:]?$/iu;
const DIRECTION =
	/\b(?:L|R|T|B|left|right|top|bottom)\s*(?:→|->|to)\s*(?:L|R|T|B|left|right|top|bottom)\b/giu;

function chainItems(segment: string, position: "first" | "middle" | "last"): string[] {
	let value = segment;
	// The words before a chain's first arrow and after its last can belong to other sentences.
	if (position === "first") value = value.split(/[.:;!?]\s|\n/u).at(-1) ?? value;
	if (position === "last") value = value.split(/[.;!?]\s|[.;!?]$|\n/u)[0] ?? value;
	value = value.replace(/\([^)]*\)/gu, " ").replace(/[:,]\s*$/u, "");
	return (
		value
			// Only "+" and "&" list parallel ends; a comma or "and" in prose usually continues a sequence.
			.split(/\s*\+\s*|\s*&\s*/u)
			.map((item) => item.trim())
			.filter((item) => stems(item).length > 0)
	);
}

// A parenthesized branch with arrows of its own ("complete? (no → ask; yes → check)") ends a
// chain: it states what follows the step before it only through the answer inside.
function arrowChains(request: string): string[] {
	let flattened = request;
	for (let previous = ""; previous !== flattened;) {
		previous = flattened;
		flattened = flattened.replace(/\(([^()]*)\)/gu, (group, inner: string) =>
			ARROW.test(inner) ? `;${inner};` : group,
		);
	}
	return flattened.split(/[\n;]/u);
}

function successorsOf(edges: readonly FlowchartEdge[]): Map<string, string[]> {
	const outgoing = new Map<string, string[]>();
	for (const edge of edges) {
		const source = edge.source;
		outgoing.set(source, [...(outgoing.get(source) ?? []), edge.target]);
	}
	return outgoing;
}

function reachesWithin(
	outgoing: ReadonlyMap<string, readonly string[]>,
	from: string,
	to: string,
	blocked: ReadonlySet<string>,
	limit: number,
): boolean {
	let frontier = [from];
	const seen = new Set(frontier);
	for (let depth = 0; depth < limit; depth += 1) {
		const next: string[] = [];
		for (const id of frontier) {
			for (const target of outgoing.get(id) ?? []) {
				if (target === to) return true;
				if (seen.has(target) || blocked.has(target)) continue;
				seen.add(target);
				next.push(target);
			}
		}
		frontier = next;
	}
	return false;
}

// A stated order can pass through intermediate steps; arrow chains limit those to three.
function arrowChainMisses(
	request: string,
	nodes: readonly FlowchartNode[],
	outgoing: ReadonlyMap<string, readonly string[]>,
	match: (item: string) => number | undefined,
): string[] {
	const missing: string[] = [];
	for (const line of arrowChains(request.replace(DIRECTION, " "))) {
		// A yes or no between two arrows labels the edge rather than naming a step.
		const segments = line.split(ARROW).filter((segment) => !BRANCH_ANSWER.test(segment.trim()));
		if (segments.length < 2) continue;
		const items = segments.map((segment, index) =>
			chainItems(
				segment,
				index === 0 ? "first" : index === segments.length - 1 ? "last" : "middle",
			),
		);
		const matched = items.map((group) => group.map((item) => ({ item, node: match(item) })));
		const chainNodes = new Set(
			matched
				.flat()
				.flatMap((entry) => (entry.node === undefined ? [] : [nodes[entry.node]?.id ?? ""])),
		);
		for (let index = 1; index < matched.length; index += 1) {
			for (const from of matched[index - 1] ?? []) {
				for (const to of matched[index] ?? []) {
					if (from.node === undefined || to.node === undefined || from.node === to.node) continue;
					const fromId = nodes[from.node]?.id ?? "";
					const toId = nodes[to.node]?.id ?? "";
					if (!reachesWithin(outgoing, fromId, toId, chainNodes, 3))
						missing.push(`${from.item} → ${to.item}`);
				}
			}
		}
	}
	return missing;
}

// Prose is checked only when both sides explicitly name one unambiguous node.
function proseNode(
	nodes: readonly FlowchartNode[],
	phrase: string,
	before: boolean,
): number | undefined {
	const tokens = stems(phrase);
	const candidates = nodes
		.flatMap((node, index) => {
			const wanted = stems(node.label);
			if (wanted.length === 0) return [];
			const positions = wanted.map((word) =>
				before
					? tokens.findLastIndex((token) => holds(new Set([token]), word))
					: tokens.findIndex((token) => holds(new Set([token]), word)),
			);
			if (positions.some((position) => position < 0)) return [];
			return [
				{
					index,
					near: before ? Math.min(...positions) : -Math.max(...positions),
					words: wanted.length,
				},
			];
		})
		.sort((left, right) => right.near - left.near || right.words - left.words);
	const [first, second] = candidates;
	return first && !(second && first.near === second.near && first.words === second.words)
		? first.index
		: undefined;
}

function proseOrderMisses(
	request: string,
	nodes: readonly FlowchartNode[],
	outgoing: ReadonlyMap<string, readonly string[]>,
	showsComponents: boolean,
): string[] {
	const missing: string[] = [];
	// "The API charges Stripe, then emails with SendGrid" orders two calls of the API, while
	// "from the app to Kafka, then to Flink" is one path.
	const calledByOne = (left: string, right: string, said: string, next: string) => {
		if (!showsComponents || CONTINUES_PATH.test(next)) return false;
		const mentioned = new Set(stems(said));
		return nodes.some(({ id, label }) => {
			const targets = outgoing.get(id) ?? [];
			return (
				targets.includes(left) &&
				targets.includes(right) &&
				stems(label).some((word) => holds(mentioned, word))
			);
		});
	};
	for (const sentence of request.split(/[.!;\n]/u)) {
		// Conditional alternatives do not state an order between their outcomes.
		if (NEGATES_ORDER.test(sentence) || /\bif\b.*\bthen\b|\b(?:otherwise|else)\b/iu.test(sentence))
			continue;
		const parts = sentence.split(/\b(?:before|then)\b/iu);
		for (let index = 1; index < parts.length; index += 1) {
			const left = parts[index - 1] ?? "";
			const from = proseNode(nodes, left, true);
			const right = parts[index] ?? "";
			const to = proseNode(nodes, right, false);
			if (from === undefined || to === undefined || from === to) continue;
			const [fromId, toId] = [nodes[from]?.id ?? "", nodes[to]?.id ?? ""];
			if (
				!calledByOne(fromId, toId, parts.slice(0, index).join(" "), right) &&
				!reachesWithin(outgoing, fromId, toId, new Set(), nodes.length)
			)
				missing.push(`${nodes[from]?.label ?? ""} → ${nodes[to]?.label ?? ""}`);
		}
	}
	return missing;
}

export function checkConnections(
	request: string,
	{ depicts, edges, nodes }: FlowchartDiagram,
	match: (item: string) => number | undefined,
	issues: CoverageIssue<FlowchartCoverageCode>[],
): void {
	const outgoing = successorsOf(edges);
	const missing = [
		...arrowChainMisses(request, nodes, outgoing, match),
		...proseOrderMisses(request, nodes, outgoing, depicts === "components"),
	];
	if (missing.length > 0) {
		issues.push({
			code: "flowchart_connection_missing",
			message: `The request connects ${quoteList([...new Set(missing)])}, but the diagram has no directed path between them. Keep every stated arrow, "X before Y" and "X then Y" continuation; "a + b → c" means both a → c and b → c.`,
		});
	}
}
