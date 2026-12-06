// @vitest-environment node
import { Buffer } from "node:buffer";
import { readFile } from "node:fs/promises";
import { describe, expect, it } from "@effect/vitest";
import { Array as Arr, Effect, Layer } from "effect";
import { McpClient, McpProtocol } from "effect/ai";
import { FetchHttpClient } from "effect/http";
import ts from "typescript";
import { vi } from "vitest";

import { ExecuteResultSchema } from "../execute.server";
import { catalog } from "../mcp-docs/catalog";
import { generateCodeModeTypes } from "../mcp-docs/types";
import { SKETCHI_CODE_MODE_TYPES } from "../mcp-docs.server";
import { type SketchiWorkerLoader } from "../sandbox.server";
import { MemoryStudioObjectBucket } from "../../projects/tests/memory-bucket";

/** A fresh module graph, as on a cold isolate: nothing from earlier requests survives. */
let worker: Promise<typeof import("../mcp.server")> | undefined;
const coldStart = Effect.sync(() => {
	vi.resetModules();
	worker = undefined;
});
const sessionHeaders: string[] = [];
/**
 * Workers load Code Mode's executor module into an isolate; this loads the same module here, so
 * execute, its RPC codec and the sketchi host calls are the production ones.
 */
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
/** Browser Run draws PNGs in production; a one-pixel PNG stands in for it. */
const pixelPng = Buffer.from(
	"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
	"base64",
);
/** Static assets: the node-logo SVGs the icon catalog's build writes. */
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
	const found = SKETCHI_CODE_MODE_TYPES.split("\n\n").find((block) =>
		block.startsWith(`type ${name} = `),
	);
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

/** Patches a small canvas holding the ids the patch-operations example names, gate and ship. */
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
	it("keeps the served declarations fresh and compilable", () => {
		const generated = generateCodeModeTypes();
		expect(SKETCHI_CODE_MODE_TYPES).toBe(generated);
		// Fixed palettes are not editable through these requests (#386).
		const consumer = `
			type Assert<T extends true> = T;
			type FixedPaletteInputs = keyof BuildMindmapRequest["spec"] | keyof BuildSequenceDiagramRequest["spec"];
			type NoPaletteInput = Assert<"style" extends FixedPaletteInputs ? false : true>;
		`;
		const source = ts.createSourceFile(
			"code-mode-types.ts",
			`${SKETCHI_CODE_MODE_TYPES}\n${consumer}`,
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

	// Agents copy these examples verbatim; one that fails teaches a call that cannot work.
	it.effect("runs every docs example through execute and gets what it promises", () =>
		Effect.gen(function* () {
			const client = yield* McpClient.McpClient;
			const execute = (yield* client.listTools()).find((tool) => tool.name === "execute")!;
			const examples = Arr.dedupeWith(
				catalog.flatMap((entry) => entry.examples ?? []),
				(left, right) => left.code === right.code,
			);
			const runs = Arr.flatMap(examples, ({ title, language, code }) => {
				if (language === "js") return [{ title, code }];
				// A JSON example is an operations list; it must parse and patch the scene it names.
				if (language === "json") return [{ title, code: patchOperationsScript(JSON.parse(code)) }];
				// A TypeScript example is a request fragment that names a built artifact; it does not run alone.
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
				// The repair example shows a rejected build's diagnostic; every other example delivers a PNG.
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
