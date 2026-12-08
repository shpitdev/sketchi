import { MAX_BUILD_REQUEST_BYTES as MAX_CODE_MODE_BUILD_REQUEST_BYTES } from "@sketchi/diagrams/http-endpoints";
import { Effect } from "effect";
import { describe, expect, it, vi } from "vitest";
import { serveDiagramsApi } from "../http.server";

const runtimeResults = vi.hoisted(() => {
	let buildFlowchartResult: unknown;
	let buildMindmapResult: unknown;
	let getArtifactResult: unknown;
	let applyDiagramPatchResult: unknown;

	return {
		getApplyDiagramPatch: () => applyDiagramPatchResult,
		getBuildFlowchart: () => buildFlowchartResult,
		getBuildMindmap: () => buildMindmapResult,
		getGetArtifact: () => getArtifactResult,
		setApplyDiagramPatch: (result: unknown) => {
			applyDiagramPatchResult = result;
		},
		setBuildFlowchart: (result: unknown) => {
			buildFlowchartResult = result;
		},
		setBuildMindmap: (result: unknown) => {
			buildMindmapResult = result;
		},
		setGetArtifact: (result: unknown) => {
			getArtifactResult = result;
		},
	};
});

vi.mock("@sketchi/diagrams/build", async (importOriginal) => ({
	...(await importOriginal<typeof import("@sketchi/diagrams/build")>()),
	buildFamily: (family: { readonly operation: string }) => () =>
		Effect.succeed(
			family.operation === "buildMindmap"
				? runtimeResults.getBuildMindmap()
				: runtimeResults.getBuildFlowchart(),
		),
}));
vi.mock("@sketchi/diagrams/artifacts/get-artifact", () => ({
	getArtifact: () => Effect.succeed(runtimeResults.getGetArtifact()),
}));
vi.mock("@sketchi/diagrams/patch/apply-patch", () => ({
	applyDiagramPatch: () => Effect.succeed(runtimeResults.getApplyDiagramPatch()),
}));

import { type StudioEnv } from "../../../server/studio-env.server";
import { runStudioEffect } from "../../../server/runtime.server";
import { MemoryStudioObjectBucket } from "../../projects/tests/memory-bucket";

function testBoundary(env: StudioEnv, request: Request) {
	return {
		env,
		request,
		platform: {
			waitUntilPromise: (promise: Promise<unknown>) => {
				void promise;
			},
		},
	};
}

function serve(env: StudioEnv, request: Request) {
	return runStudioEffect(serveDiagramsApi(request), testBoundary(env, request));
}

const env: StudioEnv = { SKETCHI_ARTIFACTS: new MemoryStudioObjectBucket() };
const handleBuildFlowchartRequest = serve;
const handleBuildMindmapRequest = serve;

function handleGetArtifactRequest(env: StudioEnv, request: Request, _artifactId: string) {
	return serve(env, request);
}

function handlePatchArtifactRequest(env: StudioEnv, request: Request, _artifactId: string) {
	return serve(env, request);
}

function issue(input: {
	readonly code: string;
	readonly hint: string;
	readonly message: string;
	readonly path?: string;
	readonly stage: string;
}) {
	return {
		code: input.code,
		severity: "error",
		stage: input.stage,
		...(input.path ? { ref: { kind: "request", path: input.path } } : {}),
		message: input.message,
		hint: input.hint,
	};
}

function failure(
	status: string,
	code: string,
	input: {
		readonly hint?: string;
		readonly message?: string;
		readonly path?: string;
		readonly stage?: string;
	} = {},
) {
	return {
		ok: false,
		status,
		issues: [
			issue({
				code,
				hint: input.hint ?? `Compatibility hint for ${status}.`,
				message: input.message ?? `Compatibility message for ${status}.`,
				...(input.path ? { path: input.path } : {}),
				stage: input.stage ?? "input",
			}),
		],
	};
}

function acceptedBuild(operation: "flowchart" | "mindmap") {
	return {
		ok: true,
		status: "accepted",
		buildId: `build-http-${operation}`,
		// The smallest valid normalized document: an accepted body is encoded through its schema.
		normalizedSpec:
			operation === "flowchart"
				? {
						id: "flowchart-http",
						title: "HTTP compatibility",
						direction: "TB",
						nodes: { start: "Start", done: "Done" },
						edges: [["start", "done"]],
					}
				: {
						id: "mindmap-http",
						type: "mindmap",
						title: "HTTP compatibility",
						root: { label: "HTTP compatibility" },
					},
		quality: {
			accepted: true,
			score: 10,
			threshold: 8,
			summary: { nodeCount: 1, edgeCount: 0 },
			checks: [],
		},
		artifact: {
			artifactId: `artifact-http-${operation}`,
			diagramId: `${operation}-http`,
			formats: [],
		},
		issues: [],
	};
}

function acceptedPatch() {
	return {
		ok: true,
		status: "accepted",
		patchId: "patch-http",
		sourceArtifactId: "artifact-source",
		artifact: {
			artifactId: "artifact-child",
			diagramId: "patch-http",
			formats: [],
			provenance: { sourceArtifactId: "artifact-source" },
		},
		issues: [],
	};
}

function acceptedGet() {
	return {
		ok: true,
		artifactId: "artifact-http",
		diagramId: "diagram-http",
		format: "scene",
		mimeType: "application/vnd.sketchi.scene+json",
		sizeBytes: 123,
	};
}

function postRequest(url: string, body: unknown): Request {
	return new Request(url, {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify(body),
	});
}

async function observe(response: Response) {
	return {
		status: response.status,
		cacheControl: response.headers.get("cache-control"),
		body: await response.json(),
	};
}

const flowchartCases = [
	["accepted", acceptedBuild("flowchart")],
	["invalid_input", failure("invalid_input", "missing_field")],
	["invalid_flowchart", failure("invalid_flowchart", "missing_start")],
	["quality_failed", failure("quality_failed", "generic_label")],
	["render_failed", failure("render_failed", "render_failed")],
	["export_failed", failure("export_failed", "export_invalid_scene")],
	["storage_failed", failure("storage_failed", "storage_write_failed")],
] as const;

const mindmapCases = [
	["accepted", acceptedBuild("mindmap")],
	["invalid_input", failure("invalid_input", "missing_field")],
	["invalid_mindmap", failure("invalid_mindmap", "disconnected_graph")],
	["quality_failed", failure("quality_failed", "generic_label")],
	["render_failed", failure("render_failed", "render_failed")],
	["export_failed", failure("export_failed", "export_invalid_scene")],
	["storage_failed", failure("storage_failed", "storage_write_failed")],
] as const;

const getCases = [
	["accepted", acceptedGet()],
	["invalid_input", failure("invalid_input", "missing_field")],
	["not_found", failure("not_found", "patch_source_unavailable")],
	["format_unavailable", failure("format_unavailable", "unsupported_artifact_format")],
	[
		"expired",
		failure("expired", "patch_source_unavailable", {
			hint: "Rebuild the artifact and use its new artifactId.",
			message: 'Artifact "artifact-expired" has expired.',
			stage: "storage",
		}),
	],
	["storage_failed", failure("storage_failed", "storage_read_failed")],
] as const;

const patchCases = [
	["accepted", acceptedPatch()],
	["invalid_input", failure("invalid_input", "missing_field")],
	["source_unavailable", failure("source_unavailable", "patch_source_unavailable")],
	["target_not_found", failure("target_not_found", "unknown_patch_target")],
	["unsupported_operation", failure("unsupported_operation", "unsupported_patch_operation")],
	[
		"connectivity_changed",
		failure("connectivity_changed", "patch_preserve_connectivity_failed", {
			hint: "Use a build operation when changing graph structure.",
			message: "Patch changed the diagram edge connectivity.",
			path: "operations",
			stage: "flowchart",
		}),
	],
	[
		"invalid_canvas",
		failure("invalid_canvas", "invalid_canvas_geometry", {
			hint: "Use shorter text that fits the node. A patch of only replaceText on mindmap topics, org-chart names, or sequence participants and messages lays the diagram out again.",
			message: 'Label does not fit inside node "node:topic-0-1" without changing its geometry.',
			stage: "canvas",
		}),
	],
	["export_failed", failure("export_failed", "export_invalid_scene")],
	["storage_failed", failure("storage_failed", "storage_write_failed")],
] as const;

function canvasSpec(elements: unknown[], layers: unknown[] = []) {
	return {
		kind: "canvas",
		version: 1,
		diagramId: "canvas-http",
		title: "HTTP compatibility",
		width: 600,
		height: 600,
		accentColor: "#111827",
		backgroundColor: "#ffffff",
		layers,
		layouts: [],
		elements,
		zOrder: elements.map((element) => (element as { readonly id: string }).id),
	};
}

// createCanvas runs for real: its status comes from the workflow, not a stub.
// Every shape sits on a hidden layer, so the export is empty: the caller's canvas to repair.
const hiddenCanvas = canvasSpec(
	[
		{
			type: "node",
			id: "hidden",
			nodeId: "hidden",
			shape: "rectangle",
			x: 10,
			y: 10,
			width: 100,
			height: 60,
			label: "Hidden",
			layerId: "back",
		},
	],
	[{ id: "back", visible: false }],
);

describe("exact-base Code Mode HTTP status compatibility corpus", () => {
	it("maps every public result family through the production handlers", async () => {
		const flowchart: Record<string, unknown> = {};
		for (const [name, result] of flowchartCases) {
			runtimeResults.setBuildFlowchart(result);
			flowchart[name] = await observe(
				await handleBuildFlowchartRequest(
					env,
					postRequest("https://studio.test/api/v1/flowcharts/build", {}),
				),
			);
		}

		const mindmap: Record<string, unknown> = {};
		for (const [name, result] of mindmapCases) {
			runtimeResults.setBuildMindmap(result);
			mindmap[name] = await observe(
				await handleBuildMindmapRequest(
					env,
					postRequest("https://studio.test/api/v1/mindmaps/build", {}),
				),
			);
		}

		const getArtifact: Record<string, unknown> = {};
		for (const [name, result] of getCases) {
			runtimeResults.setGetArtifact(result);
			getArtifact[name] = await observe(
				await handleGetArtifactRequest(
					env,
					new Request("https://studio.test/api/v1/artifacts/artifact-http"),
					"artifact-http",
				),
			);
		}

		const applyDiagramPatch: Record<string, unknown> = {};
		for (const [name, result] of patchCases) {
			runtimeResults.setApplyDiagramPatch(result);
			applyDiagramPatch[name] = await observe(
				await handlePatchArtifactRequest(
					env,
					postRequest("https://studio.test/api/v1/artifacts/artifact-source/patch", {
						operations: [{ op: "rerouteEdges" }],
					}),
					"artifact-source",
				),
			);
		}

		const canvas = await observe(
			await serve(
				env,
				postRequest("https://studio.test/api/v1/canvases/create", { spec: hiddenCanvas }),
			),
		);
		// Build ids are random; the status and issues are the contract.
		const createCanvas = {
			invalid_canvas: {
				status: canvas.status,
				cacheControl: canvas.cacheControl,
				body: { status: canvas.body.status, issues: canvas.body.issues },
			},
		};

		const requestTooLarge = await observe(
			await handleBuildFlowchartRequest(
				env,
				new Request("https://studio.test/api/v1/flowcharts/build", {
					method: "POST",
					headers: {
						"Content-Type": "application/json",
						"Content-Length": String(MAX_CODE_MODE_BUILD_REQUEST_BYTES + 1),
					},
					body: "{}",
				}),
			),
		);

		const corpus = {
			version: 1,
			lineage: {
				exactBase: "486e7169255354b8dc79cfa86e30c508721f5425",
				captureRule:
					"Response status and body observations were captured by production HTTP handlers at the exact base.",
			},
			flowchart,
			mindmap,
			getArtifact,
			applyDiagramPatch,
			createCanvas,
			requestTooLarge,
		};
		const fixturePath = `${process.cwd()}/apps/studio/src/features/build/tests/fixtures/http-status-compatibility-v1.json`;
		await expect(`${JSON.stringify(corpus, null, 2)}\n`).toMatchFileSnapshot(fixturePath);
	});
});
