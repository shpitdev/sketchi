// @vitest-environment node

import * as Assets from "@alchemy.run/cloudflare-runtime/core/bindings/assets/Assets";
import * as D1 from "@alchemy.run/cloudflare-runtime/core/bindings/d1";
import * as DurableObjectNamespace from "@alchemy.run/cloudflare-runtime/core/bindings/DurableObjectNamespace";
import * as Text from "@alchemy.run/cloudflare-runtime/core/bindings/Text";
import cloudflare, { type CloudflareVitePluginOptions } from "@alchemy.run/cloudflare-runtime/vite";
import { Effect, Layer } from "effect";
import { McpClient, McpProtocol } from "effect/ai";
import { FetchHttpClient } from "effect/http";
import { createServer } from "node:net";
import { request as httpRequest } from "node:http";
import { resolve } from "node:path";
import { preview, type PreviewServer } from "vite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

// The shared Worker settings sit outside this project's TypeScript root, so load them at runtime.
const { workerBuildOptions } = (await import(
	new URL("../../../tools/build-config/worker-vite.ts", import.meta.url).href
)) as { workerBuildOptions: (project: string) => CloudflareVitePluginOptions };

let origin = "";
let port = 0;
let worker: PreviewServer | undefined;

async function availablePort(): Promise<number> {
	const server = createServer();
	await new Promise<void>((resolveListen, reject) => {
		server.once("error", reject);
		server.listen(0, "127.0.0.1", resolveListen);
	});
	const address = server.address();
	if (!address || typeof address === "string") {
		throw new Error("Could not reserve a local Worker port.");
	}
	await new Promise<void>((resolveClose, reject) =>
		server.close((error) => (error ? reject(error) : resolveClose())),
	);
	return address.port;
}

/**
 * Serves the built Worker in local workerd, the way Alchemy serves it: the app's Vite config with
 * Alchemy's plugin injected. The bindings are local only; a runtime test never reaches Workers AI
 * or telemetry.
 */
async function startWorker(): Promise<void> {
	process.env["ALCHEMY_CLOUDFLARE_VITE_INJECTED"] = "1";
	worker = await preview({
		configFile: resolve(process.cwd(), "apps/icons/vite.config.ts"),
		logLevel: "warn",
		// Vite's own CORS middleware would answer OPTIONS before the Worker.
		preview: { host: "127.0.0.1", port, strictPort: true, cors: false },
		plugins: [
			cloudflare({
				...workerBuildOptions("icons"),
				worker: {
					name: "sketchi-icons-test",
					bindings: [
						Assets.local("ASSETS"),
						Text.local("SKETCHI_APP_SURFACE", "icons"),
						D1.local({ binding: "COMMUNITY_ICONS" }),
						DurableObjectNamespace.local({
							binding: "COMMUNITY_CLIENT_LIMIT",
							className: "ClientRateLimit",
						}),
					],
					durableObjectNamespaces: [{ className: "ClientRateLimit", sql: true }],
				},
			}),
		],
	});
}

async function stopWorker(): Promise<void> {
	await worker?.close();
	worker = undefined;
	delete process.env["ALCHEMY_CLOUDFLARE_VITE_INJECTED"];
}

describe("built icons Worker", () => {
	beforeAll(async () => {
		port = await availablePort();
		origin = `http://127.0.0.1:${port}`;
		await startWorker();
	}, 35_000);

	afterAll(stopWorker);

	it("serves icon detail, SVG, and HTTP method responses through the Worker", async () => {
		const detail = await fetch(`${origin}/api/icons/kubernetes`);
		expect(detail.status).toBe(200);
		expect(detail.headers.get("Access-Control-Allow-Origin")).toBe("*");
		await expect(detail.json()).resolves.toMatchObject({
			name: "Kubernetes",
			slug: "kubernetes",
			svg: expect.stringContaining("<svg"),
		});

		const folded = await fetch(`${origin}/api/icons/anthos-gcp-legacy`);
		expect(folded.status).toBe(200);
		await expect(folded.json()).resolves.toMatchObject({ slug: "anthos", collection: "gcp" });

		const missing = await fetch(`${origin}/api/icons/missing.svg`);
		expect(missing.status).toBe(404);

		const detailHead = await fetch(`${origin}/api/icons/kubernetes`, { method: "HEAD" });
		expect(detailHead.status).toBe(405);
		expect(detailHead.headers.get("Allow")).toBe("GET, OPTIONS");
		expect(detailHead.headers.get("Access-Control-Allow-Origin")).toBe("*");

		const raw = await fetch(`${origin}/api/icons/react.svg`);
		expect(raw.status).toBe(200);
		expect(raw.headers.get("Content-Type")).toContain("image/svg+xml");
		expect(raw.headers.get("Access-Control-Allow-Origin")).toBe("*");
		await expect(raw.text()).resolves.toContain("<svg");

		const head = await fetch(`${origin}/api/icons/react.svg`, {
			method: "HEAD",
		});
		expect(head.status).toBe(200);
		expect(head.headers.get("Content-Type")).toContain("image/svg+xml");
		expect(await head.text()).toBe("");

		const options = await fetch(`${origin}/api/icons/react.svg`, {
			method: "OPTIONS",
		});
		expect(options.status).toBe(204);
		expect(options.headers.get("Access-Control-Allow-Origin")).toBe("*");
		expect(options.headers.get("Access-Control-Allow-Methods")).toContain("HEAD");
	});

	it(
		"rejects oversized MCP bodies and keeps an initialized client working across a Worker restart",
		{ timeout: 40_000 },
		async () => {
			// Observe the early HTTP rejection while upload is in flight. Node Fetch
			// can replace this response with a socket error when workerd closes it.
			const oversized = await new Promise<{ status: number | undefined; body: string }>(
				(resolveResponse, reject) => {
					const body = JSON.stringify({
						jsonrpc: "2.0",
						id: 1,
						method: "tools/call",
						params: { name: "get_icon", arguments: { slug: "x".repeat(1024 * 1024) } },
					});
					const outgoing = httpRequest(
						`${origin}/mcp`,
						{
							method: "POST",
							headers: {
								"Content-Type": "application/json",
								Accept: "application/json, text/event-stream",
								"Content-Length": Buffer.byteLength(body),
							},
						},
						(incoming) => {
							let text = "";
							incoming.setEncoding("utf8");
							incoming.on("data", (chunk: string) => {
								text += chunk;
							});
							incoming.on("error", reject);
							incoming.on("end", () =>
								resolveResponse({ status: incoming.statusCode, body: text }),
							);
						},
					);
					outgoing.on("error", reject);
					outgoing.end(body);
				},
			);
			expect(oversized).toEqual({ status: 413, body: "" });
			await Effect.runPromise(
				Effect.gen(function* () {
					const client = yield* McpClient.McpClient;
					const tool = (yield* client.listTools()).find((tool) => tool.name === "get_icon");
					if (!tool) throw new Error("get_icon missing from built Worker");
					// A cold workerd process: no isolate, object or heap state from initialize survives.
					yield* Effect.promise(async () => {
						await stopWorker();
						await startWorker();
					});
					const result = yield* client.callTool({ tool, arguments: { slug: "kubernetes" } });
					expect(result.content[0]).toMatchObject({
						type: "text",
						text: expect.stringContaining("<svg"),
					});
					expect(result.structuredContent).toMatchObject({ slug: "kubernetes" });
				}).pipe(
					Effect.provide(
						McpClient.layerHttp({
							name: "worker-smoke",
							version: "0.0.0",
							protocol: McpProtocol.v2025_11_25,
							url: `${origin}/mcp`,
						}).pipe(Layer.provide(FetchHttpClient.layer)),
					),
				),
			);
		},
	);
});
