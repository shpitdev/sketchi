import { assert, describe, expect, it } from "@effect/vitest";
import { type CanvasSpec } from "@sketchi/drawing";
import { Cause, Clock, Duration, Effect, Exit, Fiber, Layer } from "effect";
import { TestClock } from "effect/testing";
import { randomBytes } from "node:crypto";
import { runInNewContext, runInThisContext } from "node:vm";
import { beforeEach, vi } from "vitest";

import {
	BrowserRenderPool,
	HARNESS_OPEN_TIMEOUT_MS,
	PNG_EXPORT_TIMEOUT_MS,
	type CloudflareBrowserRunBinding,
	type PngRenderRequest,
} from "../browser-render-pool.server";
import {
	BROWSER_RENDER_TIMEOUT_MS,
	createBrowserPngRenderer,
	type CodeModePngRendererNamespace,
} from "../browser-renderer.server";
import { type PngRenderResult } from "../png-renderer-object.server";

type ScriptOptions = Parameters<CloudflareBrowserRunBinding["script"]>[1];
type ScriptCall = (code: string, options: ScriptOptions) => Promise<Response>;

const harnessUrl = "https://studio.test/codemode-export-harness";
let sessions = 0;
const openScript = vi.fn<ScriptCall>();
const pageScript = vi.fn<ScriptCall>();
const closeSession = vi.fn(async (_sessionId: string) => ({ status: "closed" }));
const browserBinding: CloudflareBrowserRunBinding = {
	script: (code, options) =>
		"sessionId" in options ? pageScript(code, options) : openScript(code, options),
	closeSession,
};

const openedSession = async () =>
	new Response(JSON.stringify({ success: true, result: null }), {
		headers: {
			"content-type": "application/json",
			"cf-browser-session-id": `session-${++sessions}`,
			"cf-browser-target-id": "target",
		},
	});
const scriptError = (status: number, message: string) =>
	Response.json({ success: false, errors: [{ code: 2000, message }] }, { status });
const pngBytes = async () => new Response(new Uint8Array([80, 78, 71]));
const unavailable = async () => scriptError(503, "No browser available");

function request(): PngRenderRequest {
	return { harnessUrl, backgroundColor: "#ffffff", excalidraw: { elements: [] } };
}

const renderPng = (input: PngRenderRequest) =>
	Effect.gen(function* () {
		const pool = yield* BrowserRenderPool;
		return yield* pool.renderPng(input);
	});

const poolLayer = BrowserRenderPool.layer(browserBinding);

const pendingWakes: number[] = [];
const pendingWakesAt = (millis: number) => pendingWakes.filter((wake) => wake === millis).length;
const parkedBy = (millis: number) => pendingWakes.some((wake) => wake <= millis);

const trackedClock = Layer.effect(
	Clock.Clock,
	TestClock.testClockWith((clock) =>
		Effect.succeed<TestClock.TestClock>({
			...clock,
			sleep: (duration) =>
				Effect.suspend(() => {
					const wake = clock.currentTimeMillisUnsafe() + Duration.toMillis(duration);
					pendingWakes.push(wake);
					return clock.sleep(duration).pipe(
						Effect.ensuring(
							Effect.sync(() => {
								pendingWakes.splice(pendingWakes.indexOf(wake), 1);
							}),
						),
					);
				}),
		}),
	),
);

const macrotask = Effect.promise(() => new Promise<void>((resolve) => setTimeout(resolve, 0)));

const waitUntil = (ready: () => boolean): Effect.Effect<void> =>
	Effect.suspend(() => (ready() ? Effect.void : macrotask.pipe(Effect.andThen(waitUntil(ready)))));

const yieldTurns = Effect.replicateEffect(macrotask, 10, { discard: true });

/** Runs a submitted script the way Browser Run's Playwright runner would, against a stub page. */
async function runInFakeRunner(code: string, pageGlobals: Record<string, unknown>) {
	const script = runInThisContext(`(${code})`) as (args: unknown) => Promise<unknown>;
	const page = {
		evaluate: (fn: (arg: unknown) => unknown, arg: unknown) =>
			(runInNewContext(`(${fn.toString()})`, pageGlobals) as typeof fn)(arg),
	};
	return script({ page });
}

function exportingPage() {
	const received: unknown[] = [];
	const pageGlobals: Record<string, unknown> = {
		sketchiExportPng: async (excalidraw: unknown) => {
			received.push(JSON.parse(JSON.stringify(excalidraw)));
			return btoa("PNG");
		},
	};
	pageScript.mockImplementationOnce(async (code) => {
		const bytes = (await runInFakeRunner(code, pageGlobals)) as Uint8Array<ArrayBuffer>;
		return new Response(bytes);
	});
	return { pageGlobals, received };
}

describe("Browser Run harness page pool", () => {
	beforeEach(() => {
		sessions = 0;
		openScript.mockReset().mockImplementation(openedSession);
		pageScript.mockReset().mockImplementation(pngBytes);
		closeSession.mockClear();
		pendingWakes.length = 0;
	});

	it.effect("bounds burst admission including transient retry attempts", () =>
		Effect.gen(function* () {
			openScript
				.mockImplementationOnce(unavailable)
				.mockImplementationOnce(unavailable)
				.mockImplementationOnce(unavailable);

			const renders = yield* Effect.forkChild(
				Effect.all(
					Array.from({ length: 3 }, (_, index) =>
						renderPng({ ...request(), harnessUrl: `${harnessUrl}?client=${index}` }),
					),
					{
						concurrency: "unbounded",
					},
				),
			);
			yield* waitUntil(() => pendingWakesAt(250) === 3);
			expect(openScript).toHaveBeenCalledTimes(3);
			yield* TestClock.adjust(250);
			yield* waitUntil(() => parkedBy(1_000) || openScript.mock.calls.length > 3);
			expect(openScript).toHaveBeenCalledTimes(3);
			yield* TestClock.adjust(749);
			yield* yieldTurns;
			expect(openScript).toHaveBeenCalledTimes(3);
			yield* TestClock.adjust(1);
			yield* waitUntil(() => openScript.mock.calls.length >= 6);
			expect(openScript).toHaveBeenCalledTimes(6);
			const rendered = yield* Fiber.join(renders);

			expect(rendered).toHaveLength(3);
		}).pipe(Effect.provide(Layer.provideMerge(poolLayer, trackedClock))),
	);

	it.effect("keeps the page and does not retry a deterministic export failure", () =>
		Effect.gen(function* () {
			pageScript.mockImplementationOnce(async () => scriptError(422, "The scene was rejected"));

			const error = yield* Effect.flip(renderPng(request()));
			const rendered = yield* renderPng(request());

			expect(error).toMatchObject({
				_tag: "BrowserRenderingFailure",
				operation: "export",
				message: "The scene was rejected",
			});
			expect(rendered.coldStart).toBe(false);
			expect(openScript).toHaveBeenCalledTimes(1);
			expect(closeSession).not.toHaveBeenCalled();
		}).pipe(Effect.provide(poolLayer)),
	);

	it.effect("abandons a hung export without retrying it", () =>
		Effect.gen(function* () {
			const exportStarted = Promise.withResolvers<void>();
			pageScript.mockImplementationOnce(() => {
				exportStarted.resolve();
				return new Promise<Response>(() => {});
			});

			const fiber = yield* Effect.forkChild(Effect.flip(renderPng(request())));
			yield* Effect.promise(() => exportStarted.promise);
			yield* TestClock.adjust(PNG_EXPORT_TIMEOUT_MS);
			const error = yield* Fiber.join(fiber);
			const rendered = yield* renderPng(request());

			expect(error).toMatchObject({
				_tag: "BrowserRenderingFailure",
				operation: "export",
				message: `PNG export exceeded ${PNG_EXPORT_TIMEOUT_MS}ms.`,
			});
			expect(closeSession.mock.calls).toEqual([["session-1"]]);
			expect(new Uint8Array(rendered.png)).toEqual(new Uint8Array([80, 78, 71]));
			expect(pageScript.mock.calls.map(([, options]) => options)).toMatchObject([
				{ sessionId: "session-1" },
				{ sessionId: "session-2" },
			]);
		}).pipe(Effect.provide(poolLayer)),
	);

	it.effect("replaces a page whose session Browser Run closed and retries the export", () =>
		Effect.gen(function* () {
			yield* renderPng(request());
			pageScript.mockImplementationOnce(async () => scriptError(410, "Session closed"));

			const rendered = yield* renderPng(request());

			expect(new Uint8Array(rendered.png)).toEqual(new Uint8Array([80, 78, 71]));
			expect(closeSession.mock.calls).toEqual([["session-1"]]);
			expect(openScript).toHaveBeenCalledTimes(2);
			expect(pageScript.mock.calls.map(([, options]) => options)).toMatchObject([
				{ sessionId: "session-1" },
				{ sessionId: "session-1" },
				{ sessionId: "session-2" },
			]);
		}).pipe(Effect.provide(poolLayer)),
	);

	it.effect("fails an open that hangs past the open timeout", () =>
		Effect.gen(function* () {
			const openStarted = Promise.withResolvers<void>();
			openScript.mockImplementation(
				() =>
					new Promise<Response>(() => {
						openStarted.resolve();
					}),
			);
			const fiber = yield* Effect.forkChild(Effect.flip(renderPng(request())));
			yield* Effect.promise(() => openStarted.promise);
			yield* TestClock.adjust(HARNESS_OPEN_TIMEOUT_MS);
			const error = yield* Fiber.join(fiber);
			expect(error).toMatchObject({
				_tag: "BrowserRenderingFailure",
				operation: "open",
				message: `Opening the export harness exceeded ${HARNESS_OPEN_TIMEOUT_MS}ms.`,
			});
		}).pipe(Effect.provide(poolLayer)),
	);

	it.effect(
		"stops after three transient open failures and closes a session a failed open left",
		() =>
			Effect.gen(function* () {
				openScript.mockImplementation(async () => {
					const response = scriptError(503, "No browser available");
					response.headers.set("cf-browser-session-id", `session-${++sessions}`);
					return response;
				});
				const fiber = yield* Effect.forkChild(Effect.flip(renderPng(request())));
				yield* waitUntil(() => openScript.mock.calls.length === 1);
				yield* TestClock.adjust(250);
				yield* waitUntil(() => openScript.mock.calls.length === 2);
				yield* TestClock.adjust(750);
				const error = yield* Fiber.join(fiber);
				expect(error).toMatchObject({
					_tag: "BrowserRenderingFailure",
					operation: "open",
					message: "No browser available",
				});
				expect(openScript).toHaveBeenCalledTimes(3);
				expect(closeSession).toHaveBeenCalledTimes(3);
			}).pipe(Effect.provide(poolLayer)),
	);

	it.effect("retries an open after Retry-After and after a browser with no page", () =>
		Effect.gen(function* () {
			openScript
				.mockImplementationOnce(async () => {
					const response = scriptError(429, "Rate limited");
					response.headers.set("Retry-After", "2");
					return response;
				})
				.mockImplementationOnce(async () => scriptError(404, "No page"));

			const fiber = yield* Effect.forkChild(renderPng(request()));
			yield* waitUntil(() => openScript.mock.calls.length === 1);
			yield* TestClock.adjust(1_999);
			yield* yieldTurns;
			expect(openScript).toHaveBeenCalledTimes(1);
			yield* TestClock.adjust(1);
			yield* waitUntil(() => openScript.mock.calls.length === 2);
			yield* TestClock.adjust(750);
			const rendered = yield* Fiber.join(fiber);

			expect(openScript).toHaveBeenCalledTimes(3);
			expect(new Uint8Array(rendered.png)).toEqual(new Uint8Array([80, 78, 71]));
		}).pipe(Effect.provide(poolLayer)),
	);

	it.effect("fails at once when Retry-After outlasts the open deadline", () =>
		Effect.gen(function* () {
			openScript.mockImplementationOnce(async () => {
				const response = scriptError(429, "Rate limited");
				response.headers.set("Retry-After", String(HARNESS_OPEN_TIMEOUT_MS / 1000));
				return response;
			});
			const error = yield* Effect.flip(renderPng(request()));
			expect(error).toMatchObject({ operation: "open", message: "Rate limited" });
			expect(openScript).toHaveBeenCalledTimes(1);
		}).pipe(Effect.provide(poolLayer)),
	);

	it.effect("passes an untrusted scene to the page as data, never as code", () =>
		Effect.gen(function* () {
			const scene = JSON.parse(
				JSON.stringify({
					elements: [
						{ text: '"); globalThis.pwned = true; ("', label: "`${globalThis.pwned = true}`" },
						{ text: "</script>\u2028\u2029\\", ["__proto__"]: { polluted: true } },
					],
				}),
			) as unknown;
			const { pageGlobals, received } = exportingPage();

			const rendered = yield* renderPng({ ...request(), excalidraw: scene });

			expect(received).toEqual([scene]);
			expect(pageGlobals["pwned"]).toBeUndefined();
			expect(new Uint8Array(rendered.png)).toEqual(new Uint8Array([80, 78, 71]));
		}).pipe(Effect.provide(poolLayer)),
	);

	it.effect("compresses a scene whose JSON alone exceeds 10 MiB", () =>
		Effect.gen(function* () {
			const groupIds = Array.from({ length: 12 }, (_, index) => `group-${index}-${"g".repeat(12)}`);
			const scene = {
				elements: Array.from({ length: 20_000 }, (_, index) => ({
					id: `node-${index}`,
					type: "rectangle",
					x: index,
					y: index * 2,
					groupIds,
					text: "label ".repeat(30),
				})),
			};
			expect(JSON.stringify(scene).length).toBeGreaterThan(10 * 1024 * 1024);
			const { received } = exportingPage();

			yield* renderPng({ ...request(), excalidraw: scene });

			expect(received).toEqual([scene]);
		}).pipe(Effect.provide(poolLayer)),
	);

	it.effect("sends a logo at the 4 MiB upload limit within one Browser Run request", () =>
		Effect.gen(function* () {
			const base64 = randomBytes(4 * 1024 * 1024).toString("base64");
			pageScript.mockImplementationOnce(async () =>
				Response.json({ success: true, result: { prepared: {}, exported: {} } }),
			);
			const pool = yield* BrowserRenderPool;
			yield* pool.runIconJob({
				harnessUrl,
				job: {
					prepare: [
						{
							source: { kind: "raster", mimeType: "image/png", base64, width: 4096, height: 4096 },
							sizes: { source: 256, "lineup:source": 128 },
							quantize: true,
						},
					],
					exports: [],
				},
			});
			expect(pageScript).toHaveBeenCalledTimes(1);
		}).pipe(Effect.provide(poolLayer)),
	);

	it.effect("fails a malformed icon job result and keeps the page", () =>
		Effect.gen(function* () {
			pageScript.mockImplementationOnce(async () =>
				Response.json({ success: true, result: { prepared: { source: { png: 1 } } } }),
			);
			const pool = yield* BrowserRenderPool;
			const error = yield* Effect.flip(
				pool.runIconJob({ harnessUrl, job: { prepare: [], exports: [] } }),
			);
			expect(error).toMatchObject({
				operation: "export",
				message: "The icon job returned a malformed result.",
			});
			expect(closeSession).not.toHaveBeenCalled();
		}).pipe(Effect.provide(poolLayer)),
	);

	it.effect("refuses a payload over Browser Run's 10 MiB request limit before opening a page", () =>
		Effect.gen(function* () {
			const noise = randomBytes(8 * 1024 * 1024).toString("base64");
			const error = yield* Effect.flip(
				renderPng({ ...request(), excalidraw: { elements: [{ text: noise }] } }),
			);
			expect(error).toMatchObject({
				operation: "export",
				message: "The export payload exceeds Browser Run's 10 MiB request limit.",
			});
			expect(openScript).not.toHaveBeenCalled();
		}).pipe(Effect.provide(poolLayer)),
	);
});

function renderInput(): {
	scene: CanvasSpec;
	excalidraw: { appState: Record<string, unknown>; elements: never[] };
} {
	return {
		scene: {
			kind: "canvas",
			version: 1,
			accentColor: "#000000",
			backgroundColor: "#ffffff",
			diagramId: "test-diagram",
			elements: [],
			layers: [],
			layouts: [],
			height: 120,
			title: "Test diagram",
			width: 180,
			zOrder: [],
		},
		excalidraw: {
			appState: {},
			elements: [],
		},
	};
}

function fakeRenderers(renderPng: (request: PngRenderRequest) => Promise<PngRenderResult>) {
	const renderPngMock = vi.fn(renderPng);
	const getByName = vi.fn((_name: string) => ({ renderPng: renderPngMock }));
	const renderers: CodeModePngRendererNamespace = { getByName };
	return { getByName, renderPng: renderPngMock, renderers };
}

function restartedObjectError(): Error {
	return Object.assign(new Error("Durable Object reset because its code was updated."), {
		retryable: true,
	});
}

describe("Cloudflare Browser Run Code Mode renderer", () => {
	it.effect("maps a failed render to a typed failure without retrying", () =>
		Effect.gen(function* () {
			const { renderPng, renderers } = fakeRenderers(async () => ({
				_tag: "Failed",
				message: "Browser not running (state: unhealthy)",
				operation: "open",
			}));
			const error = yield* Effect.flip(
				createBrowserPngRenderer(renderers).renderPng(renderInput()),
			);
			expect(error).toMatchObject({
				_tag: "BrowserRenderingFailure",
				operation: "open",
				message: "Browser not running (state: unhealthy)",
			});
			expect(renderPng).toHaveBeenCalledTimes(1);
		}),
	);

	it.effect("does not retry an overloaded Durable Object", () =>
		Effect.gen(function* () {
			const { renderPng, renderers } = fakeRenderers(async () => {
				throw Object.assign(restartedObjectError(), { overloaded: true });
			});
			const error = yield* Effect.flip(
				createBrowserPngRenderer(renderers).renderPng(renderInput()),
			);
			expect(error).toMatchObject({ _tag: "BrowserRenderingFailure", operation: "durableObject" });
			expect(renderPng).toHaveBeenCalledTimes(1);
		}),
	);

	it.effect("times out with a typed failure", () =>
		Effect.gen(function* () {
			const callStarted = Promise.withResolvers<void>();
			const { renderers } = fakeRenderers(
				() =>
					new Promise<PngRenderResult>(() => {
						callStarted.resolve();
					}),
			);
			const fiber = yield* Effect.forkChild(
				createBrowserPngRenderer(renderers).renderPng(renderInput()),
			);
			yield* Effect.promise(() => callStarted.promise);
			yield* TestClock.adjust(BROWSER_RENDER_TIMEOUT_MS);
			const exit = yield* Fiber.await(fiber);

			assert.isTrue(Exit.isFailure(exit));
			if (Exit.isFailure(exit)) {
				const failure = Cause.findError(exit.cause);
				assert.isTrue(failure._tag === "Success");
				if (failure._tag === "Success") {
					assert.strictEqual(failure.success._tag, "BrowserRenderingTimeout");
				}
			}
		}),
	);
});
