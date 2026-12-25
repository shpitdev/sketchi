// @vitest-environment node
import { Buffer } from "node:buffer";
import { readFile } from "node:fs/promises";
import { describe, expect, it } from "@effect/vitest";
import { SpanContent, type TelemetrySpanRow } from "@sketchi/observability";
import { Array as Arr, Effect, Layer } from "effect";
import { McpClient, McpProtocol } from "effect/ai";
import { FetchHttpClient } from "effect/http";
import ts from "typescript";
import { vi } from "vitest";

import { USAGE_EVENT_ATTRIBUTE } from "../../build/usage-events.server";
import { ExecuteResultSchema } from "../execute.server";
import { studioCodeMode } from "../studio-operations.server";
import { type SketchiWorkerLoader } from "../sandbox.server";
import { MemoryStudioObjectBucket } from "../../projects/tests/memory-bucket";

let worker: Promise<typeof import("../mcp.server")> | undefined;
const coldStart = Effect.sync(() => {
	vi.resetModules();
	worker = undefined;
});
const sessionHeaders: string[] = [];
const inProcessLoader = {
	load: ({ modules }: { readonly modules: Readonly<Record<string, string>> }) => {
		const source = modules["executor.js"]!.replace(
			'import { WorkerEntrypoint } from "cloudflare:workers";',
			"",
		).replace("export default class CodeExecutor extends WorkerEntrypoint", "return class");
		// The executor reassigns console methods to collect logs; it gets its own console.
		// oxlint-disable-next-line no-implied-eval -- A loader evaluates module source; this is the Worker Loader's job here.
		const CodeExecutor = new Function("console", source)({ ...console });
		return { getEntrypoint: () => new CodeExecutor() };
	},
} as unknown as SketchiWorkerLoader;
const pixelPng = Buffer.from(
	"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
	"base64",
);
const assets = {
	fetch: async (input: URL) =>
		new Response(await readFile(`${process.cwd()}/packages/icons/catalog/dist${input.pathname}`)),
};
const env = {
	ASSETS: assets,
	SKETCHI_ARTIFACTS: new MemoryStudioObjectBucket(),
	LOADER: inProcessLoader,
	CODEMODE_PNG_RENDERER: {
		getByName: () => ({
			renderPng: async () => ({
				_tag: "Rendered" as const,
				png: Uint8Array.from(pixelPng).buffer,
				coldStart: false,
				timing: { queueMs: 0, openMs: 0, exportMs: 0 },
			}),
		}),
	},
};
const workerFetch = (input: RequestInfo | URL, init?: RequestInit) =>
	(worker ??= import("../mcp.server"))
		.then((module) => module.handleSketchiMcpRequest(new Request(input, init), env, () => {}))
		.then((response) => {
			const session = response.headers.get("mcp-session-id");
			if (session !== null) sessionHeaders.push(session);
			return response;
		});
/** An unchanged 2025-11-25 client of the Worker's /mcp boundary. */
const workerClient = McpClient.layerHttp({
	name: "studio-continuity",
	version: "1",
	protocol: McpProtocol.v2025_11_25,
	url: "https://studio.test/mcp",
}).pipe(
	Layer.provide(FetchHttpClient.layer),
	Layer.provide(Layer.succeed(FetchHttpClient.Fetch, workerFetch)),
);

const declaration = (name: string) => {
	const found = studioCodeMode.types
		.split("\n\n")
		.find((block) => block.startsWith(`type ${name} = `));
	if (!found) throw new Error(`Missing generated declaration ${name}`);
	return found.trim();
};
const onDemandTypes = [
	["buildFlowchart", ["BuildFlowchartRequest", "BuildOptions"]],
	["buildMindmap", ["BuildMindmapRequest", "BuildMindmapRequest_MindmapTopic"]],
	["buildSequenceDiagram", ["BuildSequenceDiagramRequest"]],
	["buildTimeline", ["BuildTimelineRequest"]],
	["buildGantt", ["BuildGanttRequest"]],
	["buildErDiagram", ["BuildErDiagramRequest"]],
	["buildClassDiagram", ["BuildClassDiagramRequest"]],
	["buildOrgChart", ["BuildOrgChartRequest"]],
	["buildVennDiagram", ["BuildVennDiagramRequest"]],
	["buildJourneyMap", ["BuildJourneyMapRequest"]],
	["buildSankey", ["BuildSankeyRequest"]],
	["buildQuadrantChart", ["BuildQuadrantChartRequest"]],
	["createCanvas", ["CreateCanvasRequest", "CanvasSpecInput", "CanvasElement"]],
	["getArtifact", ["GetArtifactRequest"]],
	["applyDiagramPatch", ["ApplyDiagramPatchRequest", "DiagramSelector"]],
	["issues", ["Issue", "IssueRef"]],
] as const;

const patchOperationsScript = (operations: unknown) => `async () => {
  const built = await sketchi.createCanvas({ spec: {
    kind: "canvas", version: 1, diagramId: "release-gate", title: "Release gate",
    width: 640, height: 320, accentColor: "#1f2937", backgroundColor: "#ffffff", layers: [], layouts: [],
    elements: [
      { type: "node", id: "gate", nodeId: "gate", shape: "rectangle", x: 60, y: 100, width: 200, height: 120, label: "Approved?" },
      { type: "node", id: "ship", nodeId: "ship", shape: "rectangle", x: 380, y: 120, width: 220, height: 80, label: "Ship" },
      { type: "arrow", id: "go", edgeId: "go", sourceNodeId: "gate", targetNodeId: "ship", points: [{ x: 260, y: 160 }, { x: 380, y: 160 }] }
    ],
    zOrder: ["gate", "ship", "go"]
  } });
  if (!built.ok) return built;
  return sketchi.applyDiagramPatch({
    source: { artifactId: built.artifact.artifactId },
    operations: ${JSON.stringify(operations)},
    options: { artifactFormats: ["scene", "excalidraw", "png"], inlineArtifacts: [] },
  });
}`;

// Hang guard for the full schema walk, not a speed budget.
describe("Code Mode MCP docs", { timeout: 60_000 }, () => {
	it("keeps the served declarations compilable", () => {
		// Fixed palettes are not editable through these requests (#386).
		const consumer = `
			type Assert<T extends true> = T;
			type FixedPaletteInputs = keyof BuildMindmapRequest["spec"] | keyof BuildSequenceDiagramRequest["spec"];
			type NoPaletteInput = Assert<"style" extends FixedPaletteInputs ? false : true>;
		`;
		const source = ts.createSourceFile(
			"code-mode-types.ts",
			`${studioCodeMode.types}\n${consumer}`,
			ts.ScriptTarget.Latest,
			true,
		);
		const options: ts.CompilerOptions = {
			noEmit: true,
			types: [],
			skipLibCheck: true,
			target: ts.ScriptTarget.ESNext,
		};
		const host = ts.createCompilerHost(options);
		const getSourceFile = host.getSourceFile.bind(host);
		host.getSourceFile = (file, ...args) =>
			file === "code-mode-types.ts" ? source : getSourceFile(file, ...args);
		const program = ts.createProgram({
			rootNames: ["code-mode-types.ts"],
			options,
			host,
		});
		expect(
			ts
				.getPreEmitDiagnostics(program)
				.map((diagnostic) => ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n")),
		).toEqual([]);
	});

	it.effect(
		"serves docs, execute and search to a client that initialized once, across cold starts, without a session",
		() =>
			Effect.gen(function* () {
				yield* coldStart;
				const client = yield* McpClient.McpClient;
				const tools = yield* client.listTools();
				expect(tools.map((tool) => tool.name).sort()).toEqual(["docs", "execute", "search"]);
				// Every client pays for discovery up front; per-family types come from docs on demand.
				expect(new TextEncoder().encode(JSON.stringify(tools)).byteLength).toBeLessThan(30_000);
				// Claude Code before v2.1.296 cuts tool descriptions at 2,048 characters.
				expect(
					tools.find((tool) => tool.name === "execute")!.description!.length,
				).toBeLessThanOrEqual(2048);
				const docs = tools.find((tool) => tool.name === "docs")!;
				for (const [topic, types] of onDemandTypes) {
					yield* coldStart;
					const result = yield* client.callTool({ tool: docs, arguments: { topic } });
					const text = result.content.map((part) => ("text" in part ? part.text : "")).join("\n");
					for (const name of types) expect(text, `${topic} ${name}`).toContain(declaration(name));
				}
				expect(sessionHeaders).toEqual([]);
			}).pipe(Effect.provide(workerClient)),
	);

	it.effect("runs every docs example through execute and gets what it promises", () =>
		Effect.gen(function* () {
			const client = yield* McpClient.McpClient;
			const execute = (yield* client.listTools()).find((tool) => tool.name === "execute")!;
			const examples = Arr.dedupeWith(
				studioCodeMode.catalog.flatMap((entry) => entry.examples ?? []),
				(left, right) => left.code === right.code,
			);
			const runs = Arr.flatMap(examples, ({ title, language, code }) => {
				if (language === "js") return [{ title, code }];
				if (language === "json") return [{ title, code: patchOperationsScript(JSON.parse(code)) }];
				return [];
			});
			const failed: Array<{
				readonly title: string;
				readonly why: string;
				readonly response: unknown;
			}> = [];
			for (const { title, code } of runs) {
				const response = yield* client.callTool({
					tool: execute,
					schema: ExecuteResultSchema,
					arguments: { code },
				});
				const result = response.result as
					| {
							readonly repairNeeded?: boolean;
							readonly issues?: ReadonlyArray<{ readonly code: string }>;
					  }
					| undefined;
				const why = !response.ok
					? "threw"
					: code.includes("repairNeeded")
						? result?.repairNeeded === true &&
							result.issues?.some((issue) => issue.code === "missing_edge_target")
							? undefined
							: "no missing_edge_target repair diagnostic"
						: response.artifactDelivery?.pngUrl === undefined
							? "no PNG delivered"
							: undefined;
				if (why) failed.push({ title, why, response });
			}
			expect(failed).toEqual([]);
		}).pipe(Effect.provide(workerClient)),
	);
});

interface ExecuteWireResult {
	readonly isError: boolean;
	readonly content: ReadonlyArray<{ readonly text: string }>;
	readonly structuredContent?: typeof ExecuteResultSchema.Type;
}

/** One raw `tools/call`, with the response as sent and the usage events the request logged. */
async function callExecute(code: string) {
	const rows: TelemetrySpanRow[] = [];
	const pending: Promise<unknown>[] = [];
	const { handleSketchiMcpRequest } = await import("../mcp.server");
	const response = await handleSketchiMcpRequest(
		new Request("https://studio.test/mcp", {
			method: "POST",
			headers: {
				accept: "application/json, text/event-stream",
				"content-type": "application/json",
				"mcp-protocol-version": "2025-11-25",
			},
			body: JSON.stringify({
				jsonrpc: "2.0",
				id: 1,
				method: "tools/call",
				params: { name: "execute", arguments: { code } },
			}),
		}),
		{
			...env,
			TELEMETRY_SPANS: {
				send: async (batch) => {
					rows.push(...(batch as TelemetrySpanRow[]));
				},
			},
		},
		(promise) => pending.push(promise),
	);
	const { result } = (await response.json()) as { readonly result: ExecuteWireResult };
	await Promise.all(pending);
	const captures = rows
		.filter((row) => row.name === "playground.codeModeUsage.capture")
		.map((row) => JSON.parse(row.attributes));
	return {
		result,
		usage: captures.map((attributes) => attributes[USAGE_EVENT_ATTRIBUTE]),
		logged: captures.map((attributes) => attributes[SpanContent.output]),
	};
}

const releaseFlow = `sketchi.buildFlowchart({
  request: 'Submit a release for review. If approved, ship it, then "Notify customers".',
  spec: {
    title: "Release approval",
    nodes: { submit: "Submit release", review: "Approved?", ship: "Ship release", hold: "Hold release" },
    edges: [["submit", "review"], ["review", "ship", "yes"], ["review", "hold", "no"]],
  },
})`;

describe("execute delivery", () => {
	it("sends what a script returns as JSON", async () => {
		const { result, usage } = await callExecute(
			"async () => ({ list: [1, undefined], gone: undefined, at: new Date(0), failed: new Error('no icon') })",
		);
		expect(result.structuredContent).toMatchObject({ ok: true });
		expect(result.structuredContent?.result).toEqual({
			list: [1, null],
			at: "1970-01-01T00:00:00.000Z",
			failed: { name: "Error", message: "no icon" },
		});
		expect(usage).toMatchObject([{ status: "ok" }]);
	});

	it.each([
		[
			"a Map",
			`async () => { await ${releaseFlow}; return { byId: new Map() }; }`,
			/type Map at "byId"/,
		],
		[
			"an unawaited build",
			`async () => ({ built: ${releaseFlow} })`,
			/type Promise at "built".*await/i,
		],
		[
			"a cycle",
			`async () => { const a = await ${releaseFlow}; a.self = a; return a; }`,
			/circular/i,
		],
		["a thrown string", `async () => { await ${releaseFlow}; throw "no icon"; }`, /^no icon$/],
		[
			"a getter that throws null",
			`async () => { await ${releaseFlow}; return { get icon() { throw null; } }; }`,
			/not JSON: a getter or toJSON threw a value without an error message\. Await/,
		],
		[
			"a toJSON that throws a string",
			`async () => { await ${releaseFlow}; return { toJSON() { throw "no icon"; } }; }`,
			/not JSON: no icon\. Await/,
		],
		[
			"two keys cut inside an emoji",
			`async () => { await ${releaseFlow}; return { by: { ["🎉".slice(0, 1)]: 1, ["😀".slice(0, 1)]: 2 } }; }`,
			/not JSON: its key "\ufffd" holds half an emoji/,
		],
	])("answers %s with an error and keeps the build's receipt", async (_name, code, error) => {
		const { result, usage } = await callExecute(code);
		expect(result.structuredContent).toMatchObject({
			ok: false,
			error: expect.stringMatching(error),
			builds: [{ operation: "buildFlowchart", ok: true }],
		});
		expect(usage).toMatchObject([
			{ status: "error", error_message: result.structuredContent?.error, artifact_count: 1 },
		]);
	});

	it("never sends or logs half an emoji, which strict JSON clients refuse to parse", async () => {
		const cutLabel = `${"a".repeat(23)}🎉${"b".repeat(80)}`;
		const { result, logged } = await callExecute(`async () => {
			const half = "Ship 🎉".slice(0, 6);
			console.log(half);
			await sketchi.buildJourneyMap({
				spec: { title: "Launch", stages: [{ label: "Plan", steps: [{ label: "${cutLabel}", score: 3 }] }] },
			});
			await sketchi.buildFlowchart({
				spec: { title: "Ids", nodes: { ["🎉".slice(0, 1)]: "A", ["😀".slice(0, 1)]: "B" }, edges: [] },
			});
			return { cut: half, whole: "Ship 🎉" };
		}`);
		expect(result.structuredContent).toMatchObject({
			ok: true,
			result: { cut: "Ship \ufffd", whole: "Ship 🎉" },
			logs: ["Ship \ufffd"],
			builds: [
				{ ok: false, issues: [{ message: expect.stringContaining("a\ufffd…") }] },
				{ ok: false, normalizedSpec: { nodes: { "\\ud83c": "A", "\\ud83d": "B" } } },
			],
		});
		expect(logged).toEqual([result.structuredContent]);
	});

	it.each([
		["a finished answer", releaseFlow.replace(/request: .*\n/, "")],
		["a coverage notice", releaseFlow],
	])("logs %s the MCP server could not encode as undelivered", async (_name, build) => {
		// The executor's log array is in script scope, so this passes the return value's own checks.
		const { result, usage, logged } = await callExecute(
			`async () => { const built = await ${build}; __logs.push(1n); return built; }`,
		);
		expect(result).toMatchObject({ isError: true });
		expect(usage).toMatchObject([
			{ status: "error", operation: "execute", artifact_count: 1, artifact_delivery: false },
		]);
		expect(logged).toMatchObject([
			{ ok: false, builds: [{ operation: "buildFlowchart", ok: true }] },
		]);
		for (const claim of ["artifactDelivery", "finalResponseText", "coverageNotice"])
			expect(logged[0]).not.toHaveProperty(claim);
	});

	it("puts the coverage notice or answer ahead of the build receipts", async () => {
		const missing = await callExecute(`async () => ${releaseFlow}`);
		const { content, structuredContent } = missing.result;
		expect(content[0]?.text).toBe(structuredContent?.coverageNotice);
		const complete = await callExecute(`async () => ${releaseFlow.replace(/request: .*\n/, "")}`);
		expect(complete.result.content[0]?.text).toBe(
			complete.result.structuredContent?.finalResponseText,
		);
		for (const [{ result }, lead] of [
			[missing, "coverageNotice"],
			[complete, "finalResponseText"],
		] as const) {
			for (const sent of [result.structuredContent, JSON.parse(result.content[1]!.text)]) {
				const keys = Object.keys(sent);
				expect(keys).toContain(lead);
				expect(keys.indexOf(lead)).toBeLessThan(keys.indexOf("result"));
				expect(keys.at(-1)).toBe("builds");
			}
		}
	});
});
