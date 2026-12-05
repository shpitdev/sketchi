import { spawn } from "node:child_process";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";

import { afterEach, describe, expect, it } from "@effect/vitest";
import { Effect, Fiber, Layer } from "effect";
import { FetchHttpClient } from "effect/http";
import { TestClock } from "effect/testing";

import { publishIcon } from "../src/community-client";
import { LocalFileSystem } from "../src/filesystem";
import { requestIconDraw } from "../src/icon-draw";

const binary = resolve(process.cwd(), "apps/cli/dist/sketchi.js");
const testParent = resolve(process.cwd(), ".memory/cli-icon-tests");

const SVG =
	'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect width="20" height="20" fill="#e01e5a"/></svg>';
const PNG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82]);
const rateLimit = {
	ok: false,
	status: "rate_limited",
	issues: [{ code: "rate_limited", message: "Slow down.", hint: "Wait." }],
};

interface Seen {
	readonly path: string;
	readonly body: Record<string, unknown>;
}

function drawn(name: string) {
	return {
		ok: true,
		status: "drawn",
		name,
		recipe: {
			parts: [{ kind: "rect" as const, x: 2, y: 2, width: 20, height: 20, fill: "#e01e5a" }],
		},
		previews: { png28: PNG.toString("base64"), png112: PNG.toString("base64") },
		excalidrawlib: {
			type: "excalidrawlib",
			version: 2,
			source: "https://sketchi.app",
			libraryItems: [{ id: `item-${name}`, status: "published", created: 1, name, elements: [] }],
		},
		judge: {
			recognizable: true,
			picked: "source",
			model: "gemini-3.8-flash",
			lineup: ["source"],
			attempts: 1,
		},
		palette: [["#e01e5a", 100]],
		author: { model: "anthropic/claude-sonnet-5-5", rounds: 2, accepted: true, turns: [] },
		usage: {
			calls: 3,
			ms: 9000,
			inputTokens: 100,
			outputTokens: 50,
			cacheReadTokens: 0,
			cacheWriteTokens: 0,
			byCall: [],
		},
	};
}

type Handler = (seen: Seen, response: ServerResponse) => void;

const servers: ReturnType<typeof createServer>[] = [];
afterEach(() => {
	for (const server of servers.splice(0)) server.close();
});

async function serve(handler: Handler) {
	const seen: Seen[] = [];
	const server = createServer((request: IncomingMessage, response) => {
		const chunks: Buffer[] = [];
		request.on("data", (chunk: Buffer) => chunks.push(chunk));
		request.on("end", () => {
			const entry = {
				path: request.url ?? "",
				body: JSON.parse(Buffer.concat(chunks).toString()) as Record<string, unknown>,
			};
			seen.push(entry);
			response.setHeader("content-type", "application/json");
			handler(entry, response);
		});
	});
	servers.push(server);
	await new Promise<void>((listening) => server.listen(0, "127.0.0.1", listening));
	const address = server.address();
	if (address === null || typeof address === "string") throw new Error("Expected a TCP address.");
	return { seen, origin: `http://127.0.0.1:${String(address.port)}` };
}

function runCli(args: readonly string[], cwd: string, env: NodeJS.ProcessEnv = {}) {
	return new Promise<{ code: number; stdout: string; stderr: string }>((complete, reject) => {
		const environment: NodeJS.ProcessEnv = { ...process.env, HOME: cwd, ...env };
		delete environment["FORCE_COLOR"];
		delete environment["NO_COLOR"];
		const child = spawn(process.execPath, [binary, ...args], { cwd, env: environment });
		const stdout: Buffer[] = [];
		const stderr: Buffer[] = [];
		child.stdout.on("data", (chunk: Buffer) => stdout.push(chunk));
		child.stderr.on("data", (chunk: Buffer) => stderr.push(chunk));
		child.on("error", reject);
		child.on("close", (code) =>
			complete({
				code: code ?? -1,
				stdout: Buffer.concat(stdout).toString(),
				stderr: Buffer.concat(stderr).toString(),
			}),
		);
	});
}

async function workspace() {
	await mkdir(testParent, { recursive: true });
	return mkdtemp(join(testParent, "run-"));
}

describe("sketchi icon draw", () => {
	it("stops retrying rate-limited draws and publishes at their caps", async () => {
		const root = await workspace();
		await writeFile(join(root, "acme.svg"), SVG);
		const limited = (wait: string) =>
			serve((_seen, response) => {
				response.statusCode = 429;
				response.setHeader("retry-after", wait);
				response.end(JSON.stringify(rateLimit));
			});
		// Three retries after the first attempt, and none when the server asks for more than 90 s.
		for (const [wait, attempts] of [
			["0", 4],
			["91", 1],
		] as const) {
			const draws = await limited(wait);
			const result = await runCli(
				["icon", "draw", "acme.svg", "--endpoint", `${draws.origin}/draw`],
				root,
			);
			expect(result.code).not.toBe(0);
			expect(draws.seen).toHaveLength(attempts);
		}

		const draws = await serve(({ body }, response) =>
			response.end(JSON.stringify(drawn(String(body["name"])))),
		);
		const store = await serve((_seen, response) => {
			response.statusCode = 429;
			response.setHeader("retry-after", "0");
			response.end(JSON.stringify({ error: { code: "rate_limited", message: "Slow down." } }));
		});
		const kept = await runCli(
			["icon", "draw", "acme.svg", "--publish", "--endpoint", `${draws.origin}/draw`],
			root,
			{ SKETCHI_COMMUNITY_ENDPOINT: `${store.origin}/api/community` },
		);
		expect(kept.code).toBe(0);
		expect(store.seen).toHaveLength(4);
		expect(kept.stdout).toContain("not published");
	});

	it("does not replay refusals after admission, malformed 429s, or redirects", async () => {
		const root = await workspace();
		await writeFile(join(root, "acme.svg"), SVG);
		for (const [status, body, code] of [
			[400, { ...rateLimit, status: "invalid_input" }, 4],
			[504, { ...rateLimit, status: "draw_timeout" }, 11],
			[429, { ...rateLimit, status: "draw_timeout" }, 12],
			[307, {}, 12],
		] as const) {
			const draws = await serve((_seen, response) => {
				response.statusCode = status;
				response.setHeader("retry-after", "0");
				response.setHeader("location", "/redirected");
				response.end(JSON.stringify(body));
			});
			const result = await runCli(
				["icon", "draw", "acme.svg", "--endpoint", `${draws.origin}/draw`],
				root,
			);
			expect(result.code).toBe(code);
			expect(draws.seen).toHaveLength(1);
			if (status === 400 || status === 504) expect(result.stderr).toContain("Slow down.");
		}
	});

	it("does not replay a 421 even when a second POST would succeed", async () => {
		const root = await workspace();
		await writeFile(join(root, "acme.svg"), SVG);
		const draws = await serve(({ body }, response) => {
			if (draws.seen.length === 1) {
				response.statusCode = 421;
				response.end("{}");
				return;
			}
			response.end(JSON.stringify(drawn(String(body["name"]))));
		});
		const result = await runCli(
			["icon", "draw", "acme.svg", "--endpoint", `${draws.origin}/draw`],
			root,
		);
		expect(draws.seen).toHaveLength(1);
		expect(result.code).toBe(12);
	});

	it.effect("times out a stalled draw body without repeating the paid POST", () =>
		Effect.gen(function* () {
			const reading = Promise.withResolvers<void>();
			let posts = 0;
			let cancelled = false;
			const fetch: typeof globalThis.fetch = () => {
				posts += 1;
				return Promise.resolve(
					new Response(
						new ReadableStream<Uint8Array>(
							{
								pull() {
									reading.resolve();
								},
								cancel() {
									cancelled = true;
								},
							},
							{ highWaterMark: 0 },
						),
					),
				);
			};
			const fiber = yield* requestIconDraw({
				endpoint: "https://studio.example/api/v1/icons/draw",
				source: { path: "acme.svg", name: "Acme" },
			}).pipe(
				Effect.provideService(FetchHttpClient.Fetch, fetch),
				Effect.provide(
					Layer.mock(LocalFileSystem, {
						readBytes: () => Effect.succeed(new TextEncoder().encode(SVG)),
					}),
				),
				Effect.flip,
				Effect.forkChild,
			);
			yield* Effect.promise(() => reading.promise);
			yield* TestClock.adjust("120 seconds");
			const failure = yield* Fiber.join(fiber);
			expect(failure).toMatchObject({ code: "icon_timeout" });
			expect(cancelled).toBe(true);
			expect(posts).toBe(1);
		}),
	);

	it.effect("times out a stalled publish and aborts its request", () =>
		Effect.gen(function* () {
			let signal: AbortSignal | null | undefined;
			const stalled: typeof globalThis.fetch = (_input, init) => {
				signal = init?.signal;
				return new Promise<Response>(() => undefined);
			};
			const fiber = yield* Effect.flip(
				publishIcon("https://icons.example/api/community", {
					name: "acme",
					recipe: drawn("acme").recipe,
					judge: { recognizable: true },
				}).pipe(Effect.provideService(FetchHttpClient.Fetch, stalled)),
			).pipe(Effect.forkChild);
			yield* Effect.promise(() => new Promise<void>((settled) => setImmediate(settled)));
			yield* TestClock.adjust("30 seconds");
			const failure = yield* Fiber.join(fiber);
			expect(failure.code).toBe("publish_failed");
			expect(signal?.aborted).toBe(true);
		}),
	);
});
