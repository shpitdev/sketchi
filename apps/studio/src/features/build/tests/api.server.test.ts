import { Predicate } from "effect";
import {
	MAX_BUILD_REQUEST_BYTES as MAX_CODE_MODE_BUILD_REQUEST_BYTES,
	MAX_CANVAS_REQUEST_BYTES,
} from "@sketchi/diagrams/http-endpoints";
import { type TelemetrySpanRow } from "@sketchi/observability";
import { describe, expect, it } from "vitest";
import { serveDiagramsApi } from "../http.server";

import { type StudioEnv } from "../../../server/studio-env.server";
import { MemoryStudioObjectBucket } from "../../projects/tests/memory-bucket";
import { runStudioEffect } from "../../../server/runtime.server";
import { USAGE_EVENT_ATTRIBUTE, USAGE_ISSUES_ATTRIBUTE } from "../usage-events.server";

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

const handleBuildFlowchartRequest = serve;
const handleBuildMindmapRequest = serve;
const handleCreateCanvasRequest = serve;

function handleGetArtifactRequest(env: StudioEnv, request: Request, _artifactId: string) {
	return serve(env, request);
}

function handlePatchArtifactRequest(env: StudioEnv, request: Request, _artifactId: string) {
	return serve(env, request);
}

function approvalSpec() {
	return {
		title: "Worker API approval flow",
		nodes: {
			request: "Request arrives",
			approve: "Approved?",
			done: "Done",
			revise: "Revise",
		},
		edges: [
			["request", "approve"],
			["approve", "done", "yes"],
			["approve", "revise", "no"],
		],
	};
}

function postRequest(url: string, body: unknown): Request {
	return new Request(url, {
		method: "POST",
		headers: {
			"Content-Type": "application/json",
		},
		body: JSON.stringify(body),
	});
}

function artifactIdFrom(value: unknown): string {
	if (
		Predicate.isObject(value) &&
		Predicate.isObject(value.artifact) &&
		typeof value.artifact.artifactId === "string"
	) {
		return value.artifact.artifactId;
	}
	throw new Error("Response did not contain an artifact id.");
}

class SpanPipeline {
	readonly rows: TelemetrySpanRow[] = [];

	async send(records: readonly unknown[]): Promise<void> {
		this.rows.push(...(records as TelemetrySpanRow[]));
	}
}

function usageCaptures(spans: SpanPipeline) {
	return spans.rows
		.filter((row) => row.name === "playground.codeModeUsage.capture")
		.map((row) => {
			const attributes = JSON.parse(row.attributes) as Record<string, unknown>;
			return {
				event: attributes[USAGE_EVENT_ATTRIBUTE],
				issues: attributes[USAGE_ISSUES_ATTRIBUTE],
				request: attributes["sketchi.input"],
				response: attributes["sketchi.output"],
				row,
			};
		});
}

describe("Code Mode API handlers", () => {
	it("binds branch labels in a downloaded Excalidraw file but not in the stored one", async () => {
		const env: StudioEnv = { SKETCHI_ARTIFACTS: new MemoryStudioObjectBucket() };
		const built = await handleBuildFlowchartRequest(
			env,
			postRequest("https://studio.test/api/v1/flowcharts/build", { spec: approvalSpec() }),
		);
		const artifactId = artifactIdFrom(await built.json());
		const read = async (delivery: string) => {
			const url = `https://studio.test/api/v1/artifacts/${artifactId}?format=excalidraw&${delivery}`;
			return (await handleGetArtifactRequest(env, new Request(url), artifactId)).json();
		};
		const label = { id: "edge:approve->done:label" };
		expect(await read("inline=true")).toMatchObject({
			inline: {
				elements: expect.arrayContaining([
					expect.objectContaining({ ...label, containerId: null }),
				]),
			},
		});
		expect(await read("raw=true")).toMatchObject({
			elements: expect.arrayContaining([
				expect.objectContaining({ ...label, containerId: "edge:approve->done" }),
			]),
		});
	});

	it("rejects a canvas request past the canvas's own ceiling with a typed 413", async () => {
		const response = await handleCreateCanvasRequest(
			{ SKETCHI_ARTIFACTS: new MemoryStudioObjectBucket() },
			new Request("https://studio.test/api/v1/canvases/create", {
				method: "POST",
				headers: {
					"Content-Type": "application/json",
					"Content-Length": String(MAX_CANVAS_REQUEST_BYTES + 1),
				},
				body: "{}",
			}),
		);

		expect(response.status).toBe(413);
		await expect(response.json()).resolves.toMatchObject({
			status: "invalid_input",
			issues: [
				{
					code: "request_too_large",
					message: `Canvas request exceeds the ${MAX_CANVAS_REQUEST_BYTES}-byte limit.`,
				},
			],
		});
	});

	it("returns 422 instead of overflowing on a 2,000-level public mindmap", async () => {
		const root: { label: string; children?: unknown[] } = { label: "root" };
		let current = root;
		for (let depth = 0; depth < 2_000; depth += 1) {
			const child: { label: string; children?: unknown[] } = {
				label: `depth ${depth}`,
			};
			current.children = [child];
			current = child;
		}
		const response = await handleBuildMindmapRequest(
			{ SKETCHI_ARTIFACTS: new MemoryStudioObjectBucket() },
			postRequest("https://studio.test/api/v1/mindmaps/build", {
				spec: { title: "Deep", root },
			}),
		);
		expect(response.status).toBe(422);
		await expect(response.json()).resolves.toMatchObject({
			ok: false,
			status: "invalid_mindmap",
			issues: [{ code: "mindmap_too_deep" }],
		});
	});

	it("rejects flowchart Content-Length above 256 KiB with a typed 413", async () => {
		const spans = new SpanPipeline();
		const response = await handleBuildFlowchartRequest(
			{ SKETCHI_ARTIFACTS: new MemoryStudioObjectBucket(), TELEMETRY_SPANS: spans },
			new Request("https://studio.test/api/v1/flowcharts/build", {
				method: "POST",
				headers: {
					"Content-Type": "application/json",
					"Content-Length": String(MAX_CODE_MODE_BUILD_REQUEST_BYTES + 1),
				},
				body: JSON.stringify({ spec: approvalSpec() }),
			}),
		);

		expect(response.status).toBe(413);
		await expect(response.json()).resolves.toMatchObject({
			ok: false,
			status: "invalid_input",
			issues: [{ code: "request_too_large", stage: "input" }],
		});
		expect(usageCaptures(spans)).toMatchObject([
			{
				event: { operation: "buildFlowchart", status_code: 413 },
				request: { omitted: true, reason: "request_too_large" },
			},
		]);
	});

	it("records the usage capture when the caller sends a traceparent", async () => {
		// The CLI and sanity checks send Effect HttpClient's default traceparent on every call.
		const spans = new SpanPipeline();
		const response = await handleBuildFlowchartRequest(
			{ SKETCHI_ARTIFACTS: new MemoryStudioObjectBucket(), TELEMETRY_SPANS: spans },
			new Request("https://studio.test/api/v1/flowcharts/build", {
				method: "POST",
				headers: {
					"Content-Type": "application/json",
					traceparent: "00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01",
				},
				body: JSON.stringify({ spec: approvalSpec() }),
			}),
		);

		expect(response.status).toBe(200);
		expect(usageCaptures(spans)).toMatchObject([
			{ event: { operation: "buildFlowchart", status_code: 200 } },
		]);
	});

	it("stops and cancels an oversized chunked flowchart body", async () => {
		let cancelled = false;
		let pullCount = 0;
		const stream = new ReadableStream<Uint8Array>({
			pull(controller) {
				pullCount += 1;
				controller.enqueue(new Uint8Array(pullCount === 1 ? MAX_CODE_MODE_BUILD_REQUEST_BYTES : 2));
			},
			cancel() {
				cancelled = true;
			},
		});
		const requestInit: RequestInit & { duplex: "half" } = {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: stream,
			duplex: "half",
		};
		const request = new Request("https://studio.test/api/v1/flowcharts/build", requestInit);

		expect(request.headers.has("content-length")).toBe(false);
		const response = await handleBuildFlowchartRequest(
			{ SKETCHI_ARTIFACTS: new MemoryStudioObjectBucket() },
			request,
		);
		expect(response.status).toBe(413);
		expect(cancelled).toBe(true);
		expect(pullCount).toBeLessThanOrEqual(3);
		await expect(response.json()).resolves.toMatchObject({
			ok: false,
			status: "invalid_input",
			issues: [{ code: "request_too_large" }],
		});
	});

	it("uses the R2-compatible artifact binding when one is configured", async () => {
		const bucket = new MemoryStudioObjectBucket();
		const spans = new SpanPipeline();
		const env = { SKETCHI_ARTIFACTS: bucket, TELEMETRY_SPANS: spans };
		const buildResponse = await handleBuildFlowchartRequest(
			env,
			postRequest("https://studio.test/api/v1/flowcharts/build", {
				spec: approvalSpec(),
			}),
		);

		expect(buildResponse.status).toBe(200);
		const built: unknown = await buildResponse.json();
		const artifactId = artifactIdFrom(built);

		expect(
			[...bucket.objects.keys()].filter((key) => key.startsWith(`codemode/${artifactId}/`)).sort(),
		).toEqual([
			`codemode/${artifactId}/document.json`,
			`codemode/${artifactId}/excalidraw.json`,
			`codemode/${artifactId}/manifest.json`,
			`codemode/${artifactId}/scene.json`,
		]);
		const excalidrawObject = await bucket.get(`codemode/${artifactId}/excalidraw.json`);
		const excalidrawJson = JSON.parse((await excalidrawObject?.text()) ?? "{}");
		expect(excalidrawJson).toMatchObject({
			type: "excalidraw",
			version: 2,
			source: "https://sketchi.app",
			files: {},
			elements: expect.any(Array),
			appState: expect.any(Object),
		});

		const getResponse = await handleGetArtifactRequest(
			env,
			new Request(`https://studio.test/api/v1/artifacts/${artifactId}?format=scene`),
			artifactId,
		);

		expect(getResponse.status).toBe(200);
		await expect(getResponse.json()).resolves.toMatchObject({
			ok: true,
			artifactId,
			format: "scene",
		});

		const [build] = usageCaptures(spans);
		expect(build).toMatchObject({
			event: {
				artifacts: [{ artifactId, diagramId: "worker-api-approval-flow" }],
				operation: "buildFlowchart",
				request_method: "POST",
				request_path: "/api/v1/flowcharts/build",
				status: "ok",
				status_code: 200,
				surface: "api",
			},
			request: { spec: { title: "Worker API approval flow" } },
			response: { ok: true, status: "accepted" },
		});
		expect([...bucket.objects.keys()].filter((key) => key.startsWith("codemode/usage/"))).toEqual(
			[],
		);
	});
});

describe("artifact patch request boundaries", () => {
	it("caps patch bodies like canvas bodies, since a patch may carry its scene inline", async () => {
		const request = new Request("https://studio.test/api/v1/artifacts/id/patch", {
			method: "POST",
			body: JSON.stringify({
				operations: [],
				padding: "x".repeat(MAX_CANVAS_REQUEST_BYTES),
			}),
		});
		const response = await handlePatchArtifactRequest(
			{ SKETCHI_ARTIFACTS: new MemoryStudioObjectBucket() },
			request,
			"id",
		);
		expect(response.status).toBe(413);
		expect(await response.json()).toMatchObject({
			issues: [
				{
					code: "request_too_large",
					message: `Artifact patch request exceeds the ${MAX_CANVAS_REQUEST_BYTES}-byte limit.`,
				},
			],
		});
	});
});
