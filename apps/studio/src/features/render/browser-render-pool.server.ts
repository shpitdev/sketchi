import { type IconImagingJob, IconImagingResult } from "@sketchi/icon-draw";
import { recordMetric } from "@sketchi/observability";
import {
	Clock,
	Context,
	Duration,
	Effect,
	Layer,
	Metric,
	Option,
	Pool,
	Predicate,
	RcMap,
	Schedule,
	Schema,
	Semaphore,
} from "effect";
import { Base64 } from "effect/encoding";

type BrowserRunScriptOptions =
	| { readonly library: "playwright"; readonly keepAlive: number; readonly timeout: number }
	| {
			readonly library: "playwright";
			readonly sessionId: string;
			readonly targetId: string;
			readonly timeout: number;
	  };

export interface CloudflareBrowserRunBinding {
	script(code: string, options: BrowserRunScriptOptions): Promise<Response>;
	closeSession(sessionId: string): Promise<unknown>;
}

/**
 * A warm harness page closes after this long without an export. The pool checks
 * once per period, so retirement takes between one and two periods.
 */
const HARNESS_PAGE_IDLE_TTL = Duration.seconds(60);
/**
 * Browser Run closes a session after this long without a script run. It outlasts
 * pool retirement, and bounds a session left behind when the Durable Object
 * restarts or an open is interrupted.
 */
const BROWSER_KEEP_ALIVE_MS = 150_000;
/** Browser Run admits three new browsers per second per account. */
const BROWSER_LAUNCHES_PER_SECOND = 3;
/**
 * Each page is its own Browser Run session; the account allows 200 at once.
 * About 40 builds in flight keep up to 11-14 exports running together, and a
 * page opens only while every open page is busy.
 */
const MAX_HARNESS_PAGES = 16;
export const HARNESS_OPEN_TIMEOUT_MS = 45_000;
export const PNG_EXPORT_TIMEOUT_MS = 30_000;
/** An icon job runs several exports and logo decodes; it gets more time than one export. */
const ICON_JOB_TIMEOUT_MS = 45_000;
/** Browser Run rejects a script request body over 10 MiB, counting its other fields. */
const BROWSER_RUN_SCRIPT_MAX_BYTES = 10 * 1024 * 1024;
const EXPORT_SCALE = 2;
const EXPORT_PADDING = 20;
const SESSION_ID_HEADER = "cf-browser-session-id";
const TARGET_ID_HEADER = "cf-browser-target-id";

const browserRenderingRetries = Metric.counter("sketchi_browser_rendering_retries", {
	description: "Browser Rendering transient session retries",
	incremental: true,
});

const BrowserRenderingOperationSchema = Schema.Literals(["durableObject", "export", "open"]);

export type BrowserRenderingOperation = typeof BrowserRenderingOperationSchema.Type;

export class BrowserRenderingFailure extends Schema.TaggedError<
	BrowserRenderingFailure,
	{ readonly brand: unique symbol }
>()("BrowserRenderingFailure", {
	cause: Schema.Defect(),
	message: Schema.String,
	operation: BrowserRenderingOperationSchema,
}) {}

export function browserFailure(operation: BrowserRenderingOperation) {
	return (cause: unknown) =>
		BrowserRenderingFailure.make({
			cause,
			message: cause instanceof Error ? cause.message : "Browser Rendering failed.",
			operation,
		});
}

/**
 * `failed` leaves the page usable, `timedOut` leaves it busy, `sessionGone` means
 * Browser Run closed it, and `unavailable` means the call never reached a browser.
 */
const ScriptFailureKind = Schema.Literals(["failed", "sessionGone", "timedOut", "unavailable"]);

class BrowserRunScriptFailure extends Schema.TaggedError<
	BrowserRunScriptFailure,
	{ readonly brand: unique symbol }
>()("BrowserRunScriptFailure", {
	kind: ScriptFailureKind,
	message: Schema.String,
	operation: Schema.Literals(["export", "open"]),
	retryAfterMs: Schema.optionalKey(Schema.Number),
}) {}

function failureKind(status: number): typeof ScriptFailureKind.Type {
	if (status === 408) return "timedOut";
	if (status === 404 || status === 410) return "sessionGone";
	if (status === 429 || status >= 500) return "unavailable";
	return "failed";
}

/** Durable Object RPC marks a failure retryable when the object restarted mid-call. */
function isRetryableDurableObjectError(cause: unknown): boolean {
	return (
		Predicate.hasProperty(cause, "retryable") &&
		cause.retryable === true &&
		!(Predicate.hasProperty(cause, "overloaded") && cause.overloaded === true)
	);
}

function recordRetry<
	E extends { readonly _tag: string; readonly operation: BrowserRenderingOperation },
>({ input: error, attempt }: Schedule.InputMetadata<E>) {
	return Effect.gen(function* () {
		yield* recordMetric(browserRenderingRetries, 1, {
			operation: error.operation,
			failureCategory: error._tag,
			surface: "browser_rendering",
		});
		yield* Effect.logWarning("Retrying Browser Rendering session", {
			attempt,
			operation: error.operation,
			failure_category: error._tag,
		});
	});
}

export const browserRenderingRetrySchedule = Schedule.exponential(250, 3).pipe(
	Schedule.upTo({ times: 2 }),
	Schedule.setInputType<BrowserRenderingFailure>(),
	Schedule.while(
		({ input }) =>
			input.operation === "durableObject" && isRetryableDurableObjectError(input.cause),
	),
	Schedule.tap(recordRetry),
);

const openRetrySchedule = Schedule.exponential(250, 3).pipe(
	Schedule.upTo({ times: 2 }),
	Schedule.setInputType<BrowserRunScriptFailure>(),
	Schedule.while(
		({ input, elapsed }) =>
			(input.kind === "unavailable" || input.kind === "sessionGone") &&
			(input.retryAfterMs ?? 0) < HARNESS_OPEN_TIMEOUT_MS - elapsed,
	),
	Schedule.modifyDelay(({ input, duration }) =>
		Effect.succeed(Duration.max(duration, Duration.millis(input.retryAfterMs ?? 0))),
	),
	Schedule.tap(recordRetry),
);

const BrowserRunErrorBody = Schema.fromJsonString(
	Schema.Struct({ errors: Schema.Array(Schema.Struct({ message: Schema.String })) }),
);
const IconJobResultBody = Schema.fromJsonString(Schema.Struct({ result: IconImagingResult }));

function callScript(
	binding: CloudflareBrowserRunBinding,
	operation: BrowserRunScriptFailure["operation"],
	code: string,
	options: BrowserRunScriptOptions,
) {
	return Effect.tryPromise({
		try: () => binding.script(code, options),
		catch: (cause) =>
			BrowserRunScriptFailure.make({
				kind: "unavailable",
				message: cause instanceof Error ? cause.message : "Browser Run could not be reached.",
				operation,
			}),
	}).pipe(
		Effect.tap((response) =>
			Effect.annotateCurrentSpan({
				http_status: response.status,
				browser_ms_used: Number(response.headers.get("X-Browser-Ms-Used")),
			}),
		),
	);
}

const failedScript = Effect.fnUntraced(function* (
	operation: BrowserRunScriptFailure["operation"],
	response: Response,
) {
	const body = yield* Effect.tryPromise(() => response.text()).pipe(
		Effect.flatMap(Schema.decodeUnknownEffect(BrowserRunErrorBody)),
		Effect.option,
	);
	const retryAfterSeconds = Number(response.headers.get("Retry-After") ?? Number.NaN);
	return yield* BrowserRunScriptFailure.make({
		kind: failureKind(response.status),
		message:
			Option.getOrUndefined(body)?.errors[0]?.message ??
			`Browser Run returned HTTP ${response.status}.`,
		operation,
		...(Number.isFinite(retryAfterSeconds) ? { retryAfterMs: retryAfterSeconds * 1000 } : {}),
	});
});

const unreadable = () =>
	BrowserRunScriptFailure.make({
		kind: "unavailable",
		message: "Browser Run returned an unreadable script result.",
		operation: "export",
	});

const readBytes = (response: Response) =>
	Effect.tryPromise({ try: () => response.arrayBuffer(), catch: unreadable });

const readIconJobResult = (response: Response) =>
	Effect.tryPromise({ try: () => response.text(), catch: unreadable }).pipe(
		Effect.flatMap((text) =>
			Schema.decodeUnknownEffect(IconJobResultBody)(text).pipe(
				Effect.mapError(() =>
					BrowserRunScriptFailure.make({
						kind: "failed",
						message: "The icon job returned a malformed result.",
						operation: "export",
					}),
				),
			),
		),
		Effect.map(({ result }) => result),
	);

function closeSession(binding: CloudflareBrowserRunBinding, sessionId: string) {
	return Effect.tryPromise(() => binding.closeSession(sessionId)).pipe(
		Effect.catch(({ cause }) =>
			Effect.logWarning("Browser Rendering session cleanup failed", {
				error_tag: cause instanceof Error ? cause.name : "BrowserCleanupFailure",
				operation: "close",
			}),
		),
		Effect.asVoid,
		Effect.withSpan("playground.browserRendering.close"),
	);
}

const encodeJson = Schema.encodeUnknownEffect(Schema.fromJsonString(Schema.Unknown));

const gzipBase64 = (text: string) =>
	Effect.tryPromise({
		try: () =>
			new Response(
				new Blob([text]).stream().pipeThrough(new CompressionStream("gzip")),
			).arrayBuffer(),
		catch: () =>
			BrowserRunScriptFailure.make({
				kind: "failed",
				message: "The export payload could not be compressed.",
				operation: "export",
			}),
	}).pipe(Effect.map((buffer) => Base64.encode(new Uint8Array(buffer))));

/**
 * The payload reaches the script as gzipped base64, whose alphabet cannot end
 * the string literal, and the page reads it only with `JSON.parse`.
 */
const scriptWithPayload = Effect.fnUntraced(function* (payload: unknown, run: string) {
	const json = yield* encodeJson(payload).pipe(
		Effect.mapError(() =>
			BrowserRunScriptFailure.make({
				kind: "failed",
				message: "The export payload is not JSON.",
				operation: "export",
			}),
		),
	);
	const code = `async ({ page }) => {
	const compressed = new Blob([Uint8Array.fromBase64("${yield* gzipBase64(json)}")]);
	const json = await new Response(
		compressed.stream().pipeThrough(new DecompressionStream("gzip")),
	).text();
	${run}
}`;
	if (code.length + 1024 > BROWSER_RUN_SCRIPT_MAX_BYTES) {
		return yield* BrowserRunScriptFailure.make({
			kind: "failed",
			message: "The export payload exceeds Browser Run's 10 MiB request limit.",
			operation: "export",
		});
	}
	return code;
});

function pngExportScript(request: PngRenderRequest) {
	return scriptWithPayload(
		{
			excalidraw: request.excalidraw,
			options: {
				backgroundColor: request.backgroundColor,
				padding: EXPORT_PADDING,
				scale: EXPORT_SCALE,
			},
		},
		`const base64 = await page.evaluate((json) => {
		const { excalidraw, options } = JSON.parse(json);
		return globalThis.sketchiExportPng(excalidraw, options);
	}, json);
	return Uint8Array.fromBase64(base64);`,
	);
}

function iconJobScript(job: IconImagingJob) {
	return scriptWithPayload(
		job,
		`return page.evaluate((json) => globalThis.sketchiIconJob(JSON.parse(json)), json);`,
	);
}

function openHarnessScript(harnessUrl: string) {
	return `async ({ page }) => {
	await page.goto(${JSON.stringify(harnessUrl)}, { waitUntil: "domcontentloaded" });
	await page.waitForFunction("window.sketchiExportReady === true");
}`;
}

interface HarnessPage {
	readonly sessionId: string;
	readonly targetId: string;
	openSequence: number;
	openMs: number;
}

const launchHarnessPage = Effect.fn("playground.browserRendering.open")(function* (
	binding: CloudflareBrowserRunBinding,
	harnessUrl: string,
) {
	const response = yield* callScript(binding, "open", openHarnessScript(harnessUrl), {
		library: "playwright",
		keepAlive: BROWSER_KEEP_ALIVE_MS,
		timeout: HARNESS_OPEN_TIMEOUT_MS,
	});
	const sessionId = response.headers.get(SESSION_ID_HEADER);
	const targetId = response.headers.get(TARGET_ID_HEADER);
	if (response.ok && sessionId && targetId) {
		return { sessionId, targetId, openSequence: 0, openMs: 0 } satisfies HarnessPage;
	}
	// Browser Run leaves a session open once the script starts, whatever the outcome.
	if (sessionId) {
		yield* closeSession(binding, sessionId);
	}
	if (response.ok) {
		return yield* BrowserRunScriptFailure.make({
			kind: "failed",
			message: "Browser Run did not return the session it opened.",
			operation: "open",
		});
	}
	return yield* failedScript("open", response);
});

function openHarnessPage(
	binding: CloudflareBrowserRunBinding,
	harnessUrl: string,
	paceLaunch: Effect.Effect<void>,
) {
	return Effect.acquireRelease(
		// Every attempt, retries included, waits its turn against the account launch rate.
		paceLaunch.pipe(
			Effect.andThen(launchHarnessPage(binding, harnessUrl)),
			Effect.retry(openRetrySchedule),
			// Waiting renders queue behind this page, so a stuck open must end.
			Effect.timeoutOrElse({
				duration: HARNESS_OPEN_TIMEOUT_MS,
				orElse: () =>
					Effect.fail(
						BrowserRunScriptFailure.make({
							kind: "timedOut",
							message: `Opening the export harness exceeded ${HARNESS_OPEN_TIMEOUT_MS}ms.`,
							operation: "open",
						}),
					),
			}),
		),
		(harness) => closeSession(binding, harness.sessionId),
		{ interruptible: true },
	).pipe(Effect.withSpan("playground.browserRendering.openHarnessPage"));
}

function runOnPage<A>(
	binding: CloudflareBrowserRunBinding,
	harness: HarnessPage,
	work: {
		readonly code: string;
		readonly label: string;
		readonly timeoutMs: number;
		readonly read: (response: Response) => Effect.Effect<A, BrowserRunScriptFailure>;
	},
) {
	return callScript(binding, "export", work.code, {
		library: "playwright",
		sessionId: harness.sessionId,
		targetId: harness.targetId,
		timeout: work.timeoutMs,
	}).pipe(
		Effect.flatMap((response) =>
			response.ok ? work.read(response) : failedScript("export", response),
		),
		Effect.timeoutOrElse({
			duration: work.timeoutMs,
			orElse: () =>
				Effect.fail(
					BrowserRunScriptFailure.make({
						kind: "timedOut",
						message: `${work.label} exceeded ${work.timeoutMs}ms.`,
						operation: "export",
					}),
				),
		}),
		Effect.withSpan("playground.browserRendering.export"),
	);
}

export interface PngRenderRequest {
	readonly harnessUrl: string;
	readonly backgroundColor: string;
	readonly excalidraw: unknown;
}

export interface PngRenderCaller {
	readonly attemptId?: string;
	readonly rayId?: string;
	readonly runId?: string;
	readonly spanId: string;
	readonly traceId: string;
}

export interface PngRenderTiming {
	readonly queueMs: number;
	readonly openMs: number;
	readonly exportMs: number;
}

interface RenderedPng {
	readonly png: ArrayBuffer;
	readonly coldStart: boolean;
	readonly timing: PngRenderTiming;
}

export interface IconJobRequest {
	readonly harnessUrl: string;
	readonly job: IconImagingJob;
}

function renderingFailure(error: BrowserRunScriptFailure) {
	return BrowserRenderingFailure.make({
		cause: error,
		message: error.message,
		operation: error.operation,
	});
}

export interface BrowserRenderPoolShape {
	readonly renderPng: (
		request: PngRenderRequest,
	) => Effect.Effect<RenderedPng, BrowserRenderingFailure>;
	readonly runIconJob: (
		request: IconJobRequest,
	) => Effect.Effect<IconImagingResult, BrowserRenderingFailure>;
}

export class BrowserRenderPool extends Context.Service<BrowserRenderPool, BrowserRenderPoolShape>()(
	"@sketchi/studio/BrowserRenderPool",
) {
	static readonly layer = (binding: CloudflareBrowserRunBinding) =>
		Layer.effect(
			BrowserRenderPool,
			Effect.gen(function* () {
				// Orders page openings against render requests to tell warm from cold.
				let sequence = 0;
				const launchStarts: number[] = [];
				const launchGate = yield* Semaphore.make(1);
				const paceLaunch = launchGate.withPermits(1)(
					Effect.gen(function* () {
						const windowStart = launchStarts.at(-BROWSER_LAUNCHES_PER_SECOND);
						const wait =
							windowStart === undefined
								? 0
								: windowStart + 1_000 - (yield* Clock.currentTimeMillis);
						if (wait > 0) {
							yield* Effect.sleep(wait);
						}
						launchStarts.push(yield* Clock.currentTimeMillis);
						launchStarts.splice(0, launchStarts.length - BROWSER_LAUNCHES_PER_SECOND);
					}),
				);

				const pagesByHarness = yield* RcMap.make({
					lookup: (harnessUrl: string) =>
						Pool.makeWithTTL({
							acquire: Effect.timed(openHarnessPage(binding, harnessUrl, paceLaunch)).pipe(
								Effect.map(([openDuration, harness]) => {
									harness.openSequence = ++sequence;
									harness.openMs = Duration.toMillis(openDuration);
									return harness;
								}),
							),
							min: 0,
							max: MAX_HARNESS_PAGES,
							timeToLive: HARNESS_PAGE_IDLE_TTL,
						}),
					idleTimeToLive: Duration.infinity,
				});

				const onHarnessPage = <A>(
					harnessUrl: string,
					work: (harness: HarnessPage) => Effect.Effect<A, BrowserRunScriptFailure>,
				) =>
					Effect.scoped(
						Effect.gen(function* () {
							const requestedAt = ++sequence;
							const startedAt = yield* Clock.currentTimeMillis;
							const pages = yield* RcMap.get(pagesByHarness, harnessUrl);
							const harness = yield* Pool.get(pages);
							const acquiredAt = yield* Clock.currentTimeMillis;
							const coldStart = harness.openSequence > requestedAt;
							const value = yield* work(harness).pipe(
								Effect.tapError((error) =>
									error.kind === "failed" ? Effect.void : Pool.invalidate(pages, harness),
								),
							);
							const exportedAt = yield* Clock.currentTimeMillis;
							// A page another caller started opening may finish within a shorter wait.
							const openMs = coldStart ? Math.min(harness.openMs, acquiredAt - startedAt) : 0;
							return { value, coldStart, openMs, exportMs: exportedAt - acquiredAt };
						}),
					).pipe(
						// A hung export is not retried; a page Browser Run lost is replaced.
						Effect.retry({
							times: 2,
							while: (error) =>
								error.operation === "export" &&
								(error.kind === "sessionGone" || error.kind === "unavailable"),
						}),
					);

				return BrowserRenderPool.of({
					renderPng: Effect.fn("playground.browserRendering.renderPool")(function* (request) {
						const startedAt = yield* Clock.currentTimeMillis;
						const code = yield* pngExportScript(request).pipe(Effect.mapError(renderingFailure));
						const {
							value: png,
							coldStart,
							openMs,
							exportMs,
						} = yield* onHarnessPage(request.harnessUrl, (harness) =>
							runOnPage(binding, harness, {
								code,
								label: "PNG export",
								timeoutMs: PNG_EXPORT_TIMEOUT_MS,
								read: readBytes,
							}),
						).pipe(Effect.mapError(renderingFailure));
						const finishedAt = yield* Clock.currentTimeMillis;
						const timing: PngRenderTiming = {
							queueMs: finishedAt - startedAt - openMs - exportMs,
							openMs,
							exportMs,
						};
						yield* Effect.annotateCurrentSpan({
							cache_mode: coldStart ? "cold" : "warm",
							queue_ms: timing.queueMs,
							open_ms: timing.openMs,
							export_ms: timing.exportMs,
						});
						return { png, coldStart, timing } satisfies RenderedPng;
					}),
					runIconJob: Effect.fn("playground.browserRendering.iconJob")(function* (request) {
						const code = yield* iconJobScript(request.job).pipe(Effect.mapError(renderingFailure));
						const { value, coldStart, exportMs } = yield* onHarnessPage(
							request.harnessUrl,
							(harness) =>
								runOnPage(binding, harness, {
									code,
									label: "The icon job",
									timeoutMs: ICON_JOB_TIMEOUT_MS,
									read: readIconJobResult,
								}),
						).pipe(Effect.mapError(renderingFailure));
						yield* Effect.annotateCurrentSpan({
							cache_mode: coldStart ? "cold" : "warm",
							export_ms: exportMs,
						});
						return value;
					}),
				});
			}),
		);
}
