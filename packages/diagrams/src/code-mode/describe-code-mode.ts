import { type DescribedOperation } from "./operation";
import {
	type CatalogEntry,
	type GuideExample,
	listed,
	type OperationDocs,
	type OrderedCatalogEntry,
	type RankedLine,
} from "./operation-docs";
import { composeTypes, declarationsFrom } from "./type-declarations";

export interface CodeModeDescription {
	/** The `execute` tool description. Fits 2,048 characters for the package's own operations. */
	readonly executeDescription: string;
	/** The description of `execute`'s `code` parameter. */
	readonly codeParameterDescription: string;
	/** TypeScript declarations of the sandbox's `sketchi` client. */
	readonly types: string;
	/** What `docs({ topic })` accepts. */
	readonly topics: readonly string[];
	readonly catalog: readonly CatalogEntry[];
}

/**
 * The code parameter states once for the builders after buildFlowchart what each topic says for
 * its own family. Flowchart labels follow FLOWCHART_RULES instead: read as applying to every
 * builder, this rule made Sol paste prompt clauses ("If parsing succeeds", "parsed") as labels.
 */
const COPY_RULE =
	"copy every item and detail the prompt states into its spec field, keeping its words and order; invent none.";

const byRank = <A extends { readonly rank: number }>(ranked: readonly A[]): readonly A[] =>
	[...ranked].sort((left, right) => left.rank - right.rank);

/**
 * The tool descriptions, types and docs catalog for exactly the given operations, so a host that
 * offers a subset describes no operation it lacks. Builders and the sandbox's `sketchi` client
 * keep the given order.
 */
export function describeCodeMode(host: {
	readonly operations: readonly DescribedOperation[];
}): CodeModeDescription {
	const offered = new Set(host.operations.map((operation) => operation.name));
	const has = (operation: string) => offered.has(operation);
	const described = host.operations.map((operation) => ({
		name: operation.name,
		docs: operation.docs(offered),
	}));
	const builders = described.flatMap(({ name, docs }) =>
		docs.index.role === "builder" ? [{ name, ...docs.index }] : [],
	);
	const helpers = byRank(
		described.flatMap(({ name, docs }) =>
			docs.index.role === "helper" ? [{ name, ...docs.index }] : [],
		),
	);
	const names = [...builders, ...helpers].map(({ name }) => name);
	const contributed = <A>(read: (docs: OperationDocs) => readonly A[] | undefined): readonly A[] =>
		described.flatMap(({ docs }) => read(docs) ?? []);
	const guideExamples = (topic: GuideExample["topic"]) =>
		byRank(
			contributed((docs) => docs.guideExamples).filter((example) => example.topic === topic),
		).map(({ example }) => example);
	const types = composeTypes(host.operations);
	const firstBuilder = builders[0]?.name;

	/**
	 * Claude Code cuts upfront-loaded MCP tool descriptions and server instructions at 4,096
	 * characters (2,048 before v2.1.296), but not parameter descriptions. The execute description is
	 * a head that fits the older window; the code parameter carries every builder's spec and rules.
	 */
	const executeDescription = [
		`Run JavaScript against the typed sketchi client. code is one async arrow function in plain JavaScript (no TypeScript, imports or named wrappers)${firstBuilder ? `: async () => sketchi.${firstBuilder}({ spec })` : "."}`,
		...(builders.length === 0
			? []
			: [
					`Builders: ${builders.map(({ name }) => name).join(", ")}. The code parameter gives each one's spec and rules${builders.flatMap(({ executeCaveat }) => (executeCaveat ? [`, ${executeCaveat}`] : [])).join("")}.`,
				]),
		"Helpers:",
		...helpers.flatMap(({ executeSummary }) => (executeSummary ? [`- ${executeSummary}`] : [])),
		...contributed((docs) => docs.executeRules).map((rule) => `- ${rule}`),
		"- When a build resolves to { ok: false, issues: [{ code, message, hint }] }, fix the spec per hint and rebuild.",
		"- Return the accepted result. If execute adds coverageNotice, do what it says first; otherwise copy finalResponseText verbatim as the final answer and stop, never recreating the diagram as Markdown, Mermaid, a file or an Antigravity artifact.",
	].join("\n");

	const codeParameter = contributed((docs) => (docs.codeParameter ? [docs.codeParameter] : []));
	const blocks = codeParameter.flatMap((text) => (text.kind === "block" ? [text.lines] : []));
	const builderSpecs = byRank(
		codeParameter.flatMap((text) => (text.kind === "builderSpec" ? [text] : [])),
	);
	const notes = codeParameter.flatMap((text) => (text.kind === "note" ? [text.line] : []));
	/**
	 * Parameter descriptions are not truncated, so every builder's spec and the rules a first build
	 * needs live here. Each topic adds what a build only needs once it fails.
	 */
	const codeParameterDescription = [
		`Accepted builds${has("applyDiagramPatch") ? " and patches" : ""} return Excalidraw and PNG URLs.`,
		...blocks.flatMap((lines) => ["", ...lines]),
		...(builderSpecs.length + notes.length === 0 ? [] : [""]),
		...(builderSpecs.length === 0
			? []
			: [`${blocks.length === 0 ? "Builders" : "Other builders"}: ${COPY_RULE}`]),
		...builderSpecs.map(({ line }) => line),
		...notes,
	].join("\n");

	const changeAccepted = [
		...(has("editFlowchart")
			? [
					`change a flowchart with editFlowchart${has("applyDiagramPatch") ? " (applyDiagramPatch refuses flowcharts)" : ""}`,
				]
			: []),
		...(has("applyDiagramPatch")
			? [
					`${has("editFlowchart") ? "for other artifacts, " : ""}use applyDiagramPatch for circle, diamond, color, movement, rerouteEdges, or replaceText tweaks`,
				]
			: []),
	];
	const agentSteps = [
		`Choose the family's builder (the execute description lists them)${has("createCanvas") ? ", or createCanvas only for layouts no builder covers" : ""}.`,
		"Inspect issues. If the build is not accepted, repair the spec and call the same build operation again.",
		...(changeAccepted.length === 0 ? [] : [`Once accepted, ${changeAccepted.join("; ")}.`]),
		"Return the accepted build or patch; do not fetch the scene just to summarize it. If execute adds coverageNotice, do what it says first; otherwise paste finalResponseText when present, or the artifactId and Excalidraw/PNG URLs. Do not create a second Markdown, Mermaid, local file, or Antigravity artifact.",
	];
	const issueLines: readonly RankedLine[] = byRank([
		{ rank: 0, line: "- input: the request shape is wrong; fix the referenced path." },
		{
			rank: 40,
			line: "- request_too_large: a Studio HTTP build request exceeded 256 KiB and was rejected with 413 before render or persistence.",
		},
		{
			rank: 70,
			line: "- quality: the diagram is valid but too weak or generic; improve labels and branching.",
		},
		...contributed((docs) => docs.issueLines),
	]);
	const issueTypes = declarationsFrom(types.declarations, "Issue");
	const acceptedBy = listed(
		["a builder", ...["editFlowchart", "createCanvas", "applyDiagramPatch"].filter(has)],
		"or",
	);

	const entries: readonly OrderedCatalogEntry[] = [
		...contributed((docs) => docs.entries),
		{
			order: 0,
			entry: {
				id: "overview",
				kind: "schema",
				title: "Harness-first Sketchi Code Mode surface",
				topic: "overview",
				keywords: ["overview", "harness", "codex", "claude", "opencode", "mcp"],
				snippet:
					"Use this MCP for external agent harnesses. It exposes docs, search, and execute only.",
				content: [
					"Sketchi Code Mode MCP is for external agent harnesses such as Codex, Claude Code, and OpenCode. It exposes docs, search, and execute; execute runs JavaScript against a typed sketchi client.",
					`The sketchi client has ${names.length} operations: ${names.join(", ")}.`,
					'Builders. Before the first call, read docs({ topic: "<builder>" }) for its request type, rules and example:',
					...builders.map(({ name, summary }) => `- ${name}: ${summary}`),
					"Helpers:",
					...helpers.map(({ summary }) => `- ${summary}`),
					`search({ query }) finds other topics such as ${has("applyDiagramPatch") ? "patchOperations and " : ""}issue repair hints.`,
					"The deliverable is the accepted Sketchi artifact: if execute adds coverageNotice, do what it says first; otherwise paste finalResponseText, or return the artifactId, formats, and Excalidraw/PNG URLs. Do not recreate it as Markdown, Mermaid, or prose.",
					"Studio chat, HTTP, and MCP share these builder request and result contracts. Sketchi-managed threads and artifact lineage are outside this surface.",
				].join("\n"),
			},
		},
		{
			order: 1,
			entry: {
				id: "execute",
				kind: "operation",
				title: "execute",
				topic: "execute",
				keywords: ["execute", "code", "javascript", "typescript", "sandbox"],
				snippet:
					has("createCanvas") && has("getArtifact") && has("applyDiagramPatch")
						? "Run an async JavaScript arrow function with the typed sketchi builders, createCanvas, artifact retrieval, and patching operations."
						: "Run an async JavaScript arrow function with the typed sketchi operations.",
				content: [
					"execute({ code }) runs one async JavaScript arrow function. Following the Code Mode pattern, typed host tools are exposed inside the sandbox as the sketchi namespace:",
					names.map((name) => `sketchi.${name}`).join(", "),
					`Write JavaScript only: no TypeScript annotations, interfaces, generics, imports, or named wrapper functions. Pass the arrow function itself, for example async () => { const result = await sketchi.${firstBuilder ?? names[0]}(...); return result; }. An outer code fence and a trailing semicolon are accepted.`,
					"The sandbox has no secrets, storage bindings, model credentials, or network access. Call sketchi methods sequentially when possible so failures can be inspected and retried deliberately.",
					`The response is { ok, error?, coverageNotice?, finalResponseText?, artifactDelivery?, result?, logs, builds }. result is the script return value as JSON, or { buildId, ok, artifactId?, png? } when it exactly repeats a reference-only build receipt; resolve buildId in builds for the full receipt. Pre-ID failures, custom values and explicit inline exports stay unchanged. A return value JSON cannot carry, such as a Map or an unawaited promise, is ok: false with an error naming it, and builds still lists what was built. builds lists every ${listed(["builder", ...["editFlowchart", "createCanvas"].filter(has)], "and")} attempt in call order, even when the script returns other data, nothing, or an error. Each receipt has operation, zero-based index, ok, status, and issues, plus buildId, quality, normalizedSpec, and artifact or partial references when available; inline exports are not duplicated. Retrieval and patch calls are not builds. A build still running when the executor times out or aborts has status: incomplete and ok: false.`,
					"When the script returns an accepted artifact, execute adds artifactDelivery (artifactId, format refs, raw Excalidraw/PNG URLs, and final-response instructions) and puts its finalResponseText first in the text content. Copy that text verbatim as the final chat answer and stop. When a flowchart misses something its request states, coverageNotice takes its place: make those edits, then answer with the edited result.",
					"For user-facing completion, return the accepted Sketchi artifactId plus Excalidraw and PNG URLs. Do not synthesize a Mermaid or Markdown replacement after Sketchi accepts an artifact. Do not call file/create/artifact tools, inspect nested inline Excalidraw JSON, or create an Antigravity artifact after that point.",
					"",
					"Generated declarations for every operation:",
					types.text,
				].join("\n"),
				examples: guideExamples("execute"),
			},
		},
		{
			order: 23,
			entry: {
				id: "agentSequence",
				kind: "example",
				title: "Agent sequence",
				topic: "agentSequence",
				keywords: ["sequence", "repair", "retry", "loop", "style after graph"],
				snippet: "Build once with the styles the request states; change a flowchart with edits.",
				content: [
					...(has("buildFlowchart")
						? [
								`A flowchart states its colors and shapes in the build ('a purple decision diamond' is { label, shape: "diamond", color: "purple" })${has("applyDiagramPatch") ? "; other families get them by patch after the build" : ""}:`,
							]
						: []),
					...agentSteps.map((step, index) => `${index + 1}. ${step}`),
					"For broad architecture prompts, keep the first build small and readable: one start, a mostly monotonic spine, a few decision or branch points, and separate terminal nodes for separate outcomes.",
				].join("\n"),
				examples: guideExamples("agentSequence"),
			},
		},
		{
			order: 24,
			entry: {
				id: "issues",
				kind: "issue",
				title: "Issue repair hints",
				topic: "issues",
				keywords: [
					"issues",
					"error",
					"repair",
					"invalid",
					"missing",
					"decision",
					"quality",
					"nonterminating_node",
					"flowchart_too_large",
					"request_too_large",
					"cycle",
					"bounded",
					"limit",
				],
				snippet:
					"Structured issues include code, stage, ref, message, and hint. Repair from those fields.",
				content: [
					"Rejected operations return structured issues with code, severity, stage, ref, message, and hint. Repair from the hint and ref, then retry.",
					...issueLines.map(({ line }) => line),
					...(issueTypes.length === 0 ? [] : ["", issueTypes.join("\n")]),
				].join("\n"),
				examples: guideExamples("issues"),
			},
		},
		{
			order: 25,
			entry: {
				id: "examples",
				kind: "example",
				title: "Executable examples",
				topic: "examples",
				keywords: ["examples", "sample", "canvas", "erd", "dashboard"],
				snippet:
					"Runnable examples for accepted graph, patch, artifact retrieval, and repair feedback.",
				content: "Use these examples as starting points for harness-generated execute code.",
				examples: guideExamples("examples"),
			},
		},
		{
			order: 26,
			entry: {
				id: "no-mermaid-wrapper-non-goal",
				kind: "non_goal",
				title: "Do not replace accepted Sketchi artifacts with Mermaid",
				topic: "overview",
				keywords: ["non-goal", "mermaid", "markdown", "artifact", "final"],
				snippet:
					"When Sketchi accepts an artifact, the final result is that artifact bundle, not a recreated Markdown diagram.",
				content: `Do not create a Markdown, Mermaid, local file, Antigravity artifact, or prose-only artifact after ${acceptedBy} succeeds.${has("getArtifact") ? " Do not call getArtifact for scene just to make a local summary." : ""} If execute adds coverageNotice, do what it says first; otherwise paste finalResponseText when present, or return the Sketchi artifactId, available formats, and raw Excalidraw/PNG URLs so the caller can open the actual generated artifact.`,
			},
		},
		{
			order: 27,
			entry: {
				id: "raw-excalidraw-non-goal",
				kind: "non_goal",
				title: "Do not edit raw Excalidraw JSON as the primary path",
				topic: "overview",
				keywords: ["non-goal", "excalidraw", "raw", "json", "structural"],
				snippet: "Native Excalidraw is an output format. Build from the family's spec instead.",
				content: `Do not use native Excalidraw JSON as build input. Use the family's builder spec${has("createCanvas") ? " or the renderer-independent CanvasSpec v1" : ""}; scene and Excalidraw remain intentional output formats${has("editFlowchart") ? "; editFlowchart changes a flowchart" : ""}${has("applyDiagramPatch") ? `${has("editFlowchart") ? " and applyDiagramPatch any other diagram" : "; applyDiagramPatch changes a diagram"}` : ""}.`,
			},
		},
		{
			order: 28,
			entry: {
				id: "managed-thread-non-goal",
				kind: "non_goal",
				title: "Managed threads are deferred",
				topic: "overview",
				keywords: ["non-goal", "threads", "managed", "lineage", "history"],
				snippet:
					"Sketchi-managed threads, message history, artifact lineage, and accepted artifact state are not in this harness surface.",
				content:
					"This MCP is for caller-owned harness state. It does not create Sketchi-managed threads, continue conversations, accept artifacts, list user artifacts, or own version history.",
			},
		},
	];
	const catalog = [...entries]
		.sort((left, right) => left.order - right.order)
		.map(({ entry }) => entry);
	const entryTopics = new Set(catalog.map((entry) => entry.topic));
	return {
		executeDescription,
		codeParameterDescription,
		types: types.text,
		topics: [
			...new Set([
				"overview",
				"execute",
				...builders.flatMap(({ name }) => (entryTopics.has(name) ? [name] : [])),
				...entryTopics,
			]),
		],
		catalog,
	};
}
