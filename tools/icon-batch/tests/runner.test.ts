import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setImmediate } from "node:timers/promises";

import * as NodeServices from "@effect/platform-node/NodeServices";
import { type SketchiIcon } from "@sketchi/icon-catalog";
import { type IconAuthorModel } from "@sketchi/icon-draw";
import { Effect } from "effect";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { attemptCeilingUsd, drawMark, type MarkAttempt } from "../src/draw-mark";
import { initializeResvg } from "../src/excalidraw-export";
import { BatchWriteError, runBatch, type RunOptions } from "../src/runner";
import { type CatalogMark } from "../src/selection";
import { type BatchAuthor, type MarkRecord, RunStore } from "../src/store";
import { ledgerCsv, summarize } from "../src/summary";

type Store = (typeof RunStore)["Service"];
const openStore = (dir: string): Promise<Store> =>
	Effect.runPromise(RunStore.make(dir).pipe(Effect.provide(NodeServices.layer)));
const readRecords = (store: Store) => Effect.runPromise(store.records);
const saveRecord = (store: Store, record: MarkRecord) => Effect.runPromise(store.save(record));
/** A batch over `store`, with draws written as async functions or Effects. */
const runWith = ({
	store,
	draw,
	...options
}: Omit<RunOptions, "draw"> & {
	readonly store: Store;
	readonly draw: (
		mark: CatalogMark,
		author: BatchAuthor,
		index: number,
	) => Promise<MarkAttempt> | Effect.Effect<MarkAttempt>;
}) =>
	Effect.runPromise(
		runBatch({
			...options,
			draw: (mark, author, index) =>
				Effect.suspend(() => {
					const drawn = draw(mark, author, index);
					return Effect.isEffect(drawn) ? drawn : Effect.promise(() => drawn);
				}),
		}).pipe(Effect.provideService(RunStore, store)),
	);

const SONNET: IconAuthorModel = "anthropic/claude-sonnet-5-5";
const OPUS: IconAuthorModel = "anthropic/claude-opus-5-5";
const authors = { first: SONNET, retry: OPUS };
const validSvg =
	'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect width="24" height="24" fill="#2496ed"/></svg>';

const icon = (slug: string, collection = "devtools-ci"): SketchiIcon => ({
	slug,
	name: slug.toUpperCase(),
	collection,
	colorMode: "multicolor",
	aliases: [],
	keywords: [],
	bytes: 100,
	svgPath: `/output/upload-ready/svg/${collection}/${slug}.svg`,
	viewBox: { minX: 0, minY: 0, width: 24, height: 24 },
});

const recipe = { parts: [{ kind: "rect", x: 4, y: 4, width: 16, height: 16, fill: "#2496ed" }] };

function attempt(
	author: BatchAuthor,
	verdict: "recognized" | "missed" | "failed",
	costUsd = 0.02,
): MarkAttempt {
	const base = {
		// A mark left to the source is drawn by Sonnet here, as most are.
		author: author === "source" ? SONNET : author,
		startedAt: "2026-11-09T00:00:00.000Z",
		calls: 3,
		inputTokens: 10_000,
		outputTokens: 1_000,
		cacheReadTokens: 0,
		cacheWriteTokens: 0,
		ms: 20_000,
		costUsd,
		estimatedCostUsd: costUsd,
		logIds: ["log"],
	};
	if (verdict === "failed") {
		return { ...base, outcome: "failed", error: { tag: "IconRecipeError", message: "No recipe." } };
	}
	return {
		...base,
		outcome: "drawn",
		recipe: recipe as MarkAttempt["recipe"] & object,
		judge: {
			recognizable: verdict === "recognized",
			picked: verdict === "recognized" ? "source" : "lookalike",
			lineup: ["source", "lookalike", "a", "b", "c"],
			model: "gemini-3.8-flash",
			attempts: 1,
		},
		rounds: 2,
		accepted: true,
		turns: [{ outcome: "drawn" }, { outcome: "accepted" }],
		previews: { png28: "AA==", png112: "AA==" },
	};
}

let root: string;
beforeEach(async () => {
	root = await mkdtemp(join(tmpdir(), "icon-batch-"));
});
afterEach(async () => {
	await rm(root, { recursive: true, force: true });
});

describe("runBatch", () => {
	it("retries a missed mark once with the stronger author, and keeps the recognized drawing", async () => {
		const store = await openStore(root);
		const plans: Record<string, Array<"recognized" | "missed" | "failed">> = {
			first: ["recognized"],
			rescued: ["missed", "recognized"],
			missed: ["missed", "missed"],
			broken: ["failed", "failed"],
		};
		const calls: string[] = [];
		const outcome = await runWith({
			marks: Object.keys(plans).map((slug) => icon(slug)),
			store,
			concurrency: 2,
			spendCapUsd: 10,
			authors,
			draw: async (mark, author, index) => {
				calls.push(`${mark.slug}:${author}`);
				return attempt(author, plans[mark.slug]![index]!);
			},
		});
		expect(outcome).toMatchObject({ settled: 4, pending: 0, capped: false });
		expect(calls.filter((call) => call.endsWith(OPUS)).sort()).toEqual([
			`broken:${OPUS}`,
			`missed:${OPUS}`,
			`rescued:${OPUS}`,
		]);
		const records = Object.fromEntries(
			(await readRecords(store)).map((record) => [record.slug, record]),
		);
		expect(records["first"]).toMatchObject({ status: "recognized", chosen: 0 });
		expect(records["rescued"]).toMatchObject({ status: "recognized", chosen: 1 });
		expect(records["missed"]).toMatchObject({ status: "unrecognized", chosen: 1 });
		expect(records["broken"]?.status).toBe("failed");
		expect(records["broken"]?.chosen).toBeUndefined();

		const summary = summarize(Object.values(records));
		expect(summary).toMatchObject({
			settled: 4,
			recognized: 2,
			recognizedFirst: 1,
			rescued: 1,
			unrecognized: 1,
			failed: 1,
			attempts: 7,
		});
		expect(summary.costUsd).toBeCloseTo(0.14);
		expect(ledgerCsv(Object.values(records)).split("\n")[0]).toContain("judge_picked");
	});

	it("starts no draw that could pass the spend cap, and resumes where it stopped", async () => {
		const store = await openStore(root);
		const marks = ["a", "b", "c", "d", "e"].map((slug) => icon(slug));
		const draw = async (_mark: unknown, author: BatchAuthor) => attempt(author, "recognized", 0.05);
		// Each draw holds its $0.06 ceiling: $0.20 fits three, one at a time.
		const ceilingUsd = () => 0.06;
		const stopped = await runWith({
			marks,
			store,
			concurrency: 1,
			spendCapUsd: 0.2,
			authors,
			draw,
			ceilingUsd,
		});
		expect(stopped).toMatchObject({ settled: 3, pending: 2, capped: true });
		expect(stopped.spentUsd).toBeCloseTo(0.15);

		const resumed = await runWith({
			marks,
			store,
			concurrency: 2,
			spendCapUsd: 1,
			authors,
			draw,
			ceilingUsd,
		});
		expect(resumed).toMatchObject({ settled: 5, pending: 0, capped: false });
		expect(resumed.spentUsd).toBeCloseTo(0.25);
	});

	it("bounds each attempt by the most it can cost, so a dear draw never passes the cap", async () => {
		// A draw at the engine's limits costs far more than a typical one; a $0.10 cap fits none.
		expect(attemptCeilingUsd(SONNET)).toBeGreaterThan(0.3);
		expect(attemptCeilingUsd(OPUS)).toBeGreaterThan(attemptCeilingUsd(SONNET));
		const store = await openStore(root);
		let draws = 0;
		const outcome = await runWith({
			marks: [icon("dear")],
			store,
			concurrency: 1,
			spendCapUsd: 0.1,
			authors,
			draw: async (_mark, author) => {
				draws += 1;
				return attempt(author, "recognized", 0.2);
			},
		});
		expect(draws).toBe(0);
		expect(outcome).toMatchObject({ settled: 0, pending: 1, capped: true, spentUsd: 0 });
	});

	it("waits for draws in flight to settle before deciding the cap is reached", async () => {
		const store = await openStore(root);
		// Two $0.10 ceilings fill a $0.20 cap, but each draw costs a cent: all five fit.
		const twoStarted = Promise.withResolvers<void>();
		const release = Promise.withResolvers<void>();
		let started = 0;
		const batch = runWith({
			marks: ["a", "b", "c", "d", "e"].map((slug) => icon(slug)),
			store,
			concurrency: 4,
			spendCapUsd: 0.2,
			authors,
			ceilingUsd: () => 0.1,
			draw: async (_mark, author) => {
				if (++started === 2) twoStarted.resolve();
				await release.promise;
				return attempt(author, "recognized", 0.01);
			},
		});
		await twoStarted.promise;
		await setImmediate();
		const admitted = started;
		release.resolve();
		const outcome = await batch;
		expect(admitted).toBe(2);
		expect(started).toBe(5);
		expect(outcome).toMatchObject({ settled: 5, pending: 0, capped: false });
		expect(outcome.spentUsd).toBeCloseTo(0.05);
	});

	it("does not strand a waiter when settled draws spend the exact cap", async () => {
		const store = await openStore(root);
		const ceiling = attemptCeilingUsd(OPUS);
		const draw = vi.fn(async () => attempt(OPUS, "recognized", ceiling));
		const outcome = await runWith({
			marks: ["a", "b", "c", "d", "e"].map((slug) => icon(slug)),
			store,
			concurrency: 4,
			spendCapUsd: 4 * ceiling,
			authors: { first: OPUS, retry: OPUS },
			draw,
		});
		expect(outcome).toMatchObject({ settled: 4, pending: 1, capped: true, spentUsd: 4 * ceiling });
		expect(draw).toHaveBeenCalledTimes(4);
	}, 5_000);

	it("keeps a failed checkpoint's reservation across restart without replaying the draw", async () => {
		const store = await openStore(root);
		const tmp = join(store.marksDir, "charged.json.tmp");
		const ceiling = attemptCeilingUsd(OPUS);
		const draw = vi
			.fn(async () => attempt(OPUS, "recognized", ceiling))
			.mockImplementationOnce(async () => {
				await mkdir(tmp);
				return attempt(OPUS, "recognized", ceiling);
			});
		const options = {
			marks: [icon("charged")],
			concurrency: 1,
			spendCapUsd: ceiling,
			authors: { first: OPUS, retry: OPUS },
		};
		const failure = await runWith({ ...options, store, draw }).catch((error: unknown) => error);
		expect(failure).toMatchObject({ spentUsd: ceiling });
		await rm(tmp, { recursive: true });
		const restart = await openStore(root);
		for (const spendCapUsd of [ceiling, 2 * ceiling]) {
			const outcome = await runWith({ ...options, store: restart, spendCapUsd, draw });
			expect(outcome).toMatchObject({
				settled: 0,
				pending: 1,
				spentUsd: ceiling,
				unresolved: ["charged"],
			});
		}
		const unresolved = await readRecords(restart);
		expect(summarize(unresolved)).toMatchObject({ attempts: 0, unresolved: 1, costUsd: ceiling });
		expect(ledgerCsv(unresolved)).toContain("charged,CHARGED,devtools-ci,unresolved,0,");
		if (!(failure instanceof BatchWriteError)) throw new Error("Expected a write failure");
		for (const replacement of failure.unwritten) await saveRecord(restart, replacement);
		const reconciled = await runWith({ ...options, store: restart, draw });
		expect(reconciled).toMatchObject({ settled: 1, pending: 0, spentUsd: ceiling, unresolved: [] });
		expect(draw).toHaveBeenCalledTimes(1);
	});

	it("does not dispatch if the reservation cannot be written", async () => {
		const store = await openStore(root);
		await mkdir(join(store.marksDir, "blocked.json.tmp"), { recursive: true });
		const draw = vi.fn(async () => attempt(SONNET, "recognized"));
		await expect(
			runWith({
				marks: [icon("blocked")],
				store,
				concurrency: 1,
				spendCapUsd: 2,
				authors,
				draw,
			}),
		).rejects.toMatchObject({ spentUsd: 0 });
		expect(draw).not.toHaveBeenCalled();
		expect(await readRecords(store)).toEqual([]);
	});

	it.each(["preview", "record"] as const)(
		"closes admissions on a failed %s write, then drains and charges the live draw",
		async (step) => {
			const writing = Promise.withResolvers<void>();
			const failWrite = Promise.withResolvers<void>();
			const finishLive = Promise.withResolvers<void>();
			const liveStarted = Promise.withResolvers<void>();
			const writeEnded = Promise.withResolvers<void>();
			const fail = <E>(write: Effect.Effect<void, E>) =>
				Effect.promise(async () => {
					writing.resolve();
					await failWrite.promise;
				}).pipe(Effect.andThen(write), Effect.ensuring(Effect.sync(() => writeEnded.resolve())));
			const real = await openStore(root);
			let store = real;
			const broken = icon("broken");
			const { previews: _, ...previous } = attempt(SONNET, "missed", 0.125);
			const checkpoint = {
				slug: "broken",
				name: "BROKEN",
				collection: "devtools-ci",
				attempts: [previous],
			};
			await saveRecord(store, checkpoint);
			if (step === "preview") {
				store = {
					...real,
					savePreviews: (slug, index, previews) =>
						slug !== broken.slug
							? real.savePreviews(slug, index, previews)
							: fail(
									Effect.promise(() =>
										mkdir(real.previewPath(slug, index, 28), { recursive: true }),
									).pipe(Effect.andThen(real.savePreviews(slug, index, previews))),
								),
				};
			} else {
				store = {
					...real,
					save: (record) =>
						record.slug !== broken.slug || record.reservation
							? real.save(record)
							: fail(
									Effect.promise(() => mkdir(join(real.marksDir, `${broken.slug}.json.tmp`))).pipe(
										Effect.andThen(real.save(record)),
									),
								),
				};
			}

			const draws: string[] = [];
			const marks = [broken, icon("live"), icon("waiting"), icon("queued")];
			const options = {
				store,
				marks,
				authors,
				concurrency: 3,
				ceilingUsd: () => 1,
				spendCapUsd: 2.125,
			};
			let finished = false;
			const failure = runWith({
				...options,
				draw: async (mark, author, index) => {
					draws.push(`${mark.slug}:${index}`);
					if (mark.slug === "live") {
						liveStarted.resolve();
						await finishLive.promise;
					}
					return attempt(author, "recognized", mark.slug === "live" ? 0.25 : 0.5);
				},
			}).catch((error: unknown) => {
				finished = true;
				return error;
			});
			await Promise.all([liveStarted.promise, writing.promise]);
			await setImmediate();
			const beforeFailure = [...draws].sort();
			failWrite.resolve();
			await writeEnded.promise;
			await setImmediate();
			const finishedBeforeDrain = finished;
			finishLive.resolve();
			const error = await failure;
			expect({ beforeFailure, draws: draws.sort(), finishedBeforeDrain }).toEqual({
				beforeFailure: ["broken:1", "live:0"],
				draws: ["broken:1", "live:0"],
				finishedBeforeDrain: false,
			});
			expect(error).toMatchObject({ spentUsd: step === "record" ? 1.375 : 0.875 });
			const records = await readRecords(store);
			expect(records.find((record) => record.slug === "live")).toMatchObject({
				status: "recognized",
				attempts: [{ costUsd: 0.25 }],
			});
			const saved = records.find((record) => record.slug === "broken");
			if (step === "record") {
				expect(saved).toMatchObject({
					...checkpoint,
					reservation: { author: OPUS, ceilingUsd: 1 },
				});
				expect(saved).not.toHaveProperty("status");
				expect(error).toMatchObject({
					unwritten: [{ slug: "broken", attempts: [previous, { costUsd: 0.5, logIds: ["log"] }] }],
				});
			} else {
				expect(saved).toMatchObject({
					status: "recognized",
					attempts: [previous, { costUsd: 0.5 }],
				});
				expect(error).toMatchObject({ unwritten: [] });
				const resumed: string[] = [];
				const outcome = await runWith({
					...options,
					draw: async (mark, author) => {
						resumed.push(mark.slug);
						return attempt(author, "recognized", 0.125);
					},
				});
				expect(resumed).toEqual(["waiting", "queued"]);
				expect(outcome).toMatchObject({ settled: 4, spentUsd: 1.125 });
			}
		},
	);

	it("keeps a draw that throws as a failed attempt counted at its ceiling", async () => {
		const store = await openStore(root);
		const outcome = await runWith({
			marks: [icon("broken")],
			store,
			concurrency: 1,
			spendCapUsd: 10,
			authors,
			ceilingUsd: (author) => (author === SONNET ? 0.5 : 1),
			draw: async () => {
				throw new Error("logs unreachable");
			},
		});
		expect(outcome).toMatchObject({ settled: 1, capped: false });
		expect(outcome.spentUsd).toBeCloseTo(1.5);
		const [record] = await readRecords(store);
		expect(record?.status).toBe("failed");
		expect(record?.attempts.map((done) => done.error)).toEqual([
			{ tag: "Defect", message: "logs unreachable" },
			{ tag: "Defect", message: "logs unreachable" },
		]);
	});

	it("leaves the first author to the source, holding the dearer model's ceiling, and retries with Opus", async () => {
		expect(attemptCeilingUsd("source")).toBe(attemptCeilingUsd(OPUS));
		const store = await openStore(root);
		const calls: BatchAuthor[] = [];
		const held: BatchAuthor[] = [];
		const outcome = await runWith({
			marks: [icon("missed")],
			store,
			concurrency: 1,
			spendCapUsd: 10,
			authors: { first: "source", retry: OPUS },
			ceilingUsd: (author) => {
				held.push(author);
				return 1;
			},
			draw: async (_mark, author) => {
				calls.push(author);
				return attempt(author, "missed");
			},
		});
		expect(outcome).toMatchObject({ settled: 1, capped: false });
		expect(calls).toEqual(["source", OPUS]);
		expect(held).toContain("source");
		const [record] = await readRecords(store);
		// The attempt records the model the source chose.
		expect(record?.attempts.map((done) => done.author)).toEqual([SONNET, OPUS]);
	});

	it("counts a mark the cap left pending in spend and in the ledger", async () => {
		const store = await openStore(root);
		// The Sonnet attempt fits; the Opus retry's ceiling does not.
		const outcome = await runWith({
			marks: [icon("halfway")],
			store,
			concurrency: 1,
			spendCapUsd: 0.5,
			authors,
			ceilingUsd: (author) => (author === SONNET ? 0.1 : 1),
			draw: async (_mark, author) => attempt(author, "missed", 0.02),
		});
		expect(outcome).toMatchObject({ settled: 0, pending: 1, capped: true });
		const records = await readRecords(store);
		expect(summarize(records)).toMatchObject({ settled: 0, pending: 1, attempts: 1 });
		expect(summarize(records).costUsd).toBeCloseTo(0.02);
		const [, row] = ledgerCsv(records).split("\n");
		expect(row).toMatch(/^halfway,HALFWAY,devtools-ci,pending,1,/u);
	});
});

it("charges the failed draw's ceiling when its log never prices and does not replay the POST", async () => {
	await initializeResvg();
	vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
	try {
		const store = await openStore(root);
		const reading = Promise.withResolvers<void>();
		let posts = 0;
		const fetch: typeof globalThis.fetch = async (_input, init) => {
			if (init?.method === "POST") {
				posts++;
				return Response.json(
					{ type: "error", error: { type: "invalid_request_error", message: "refused" } },
					{ status: 400, headers: { "cf-aig-log-id": "log-1" } },
				);
			}
			reading.resolve();
			return Response.json({ result: {} });
		};
		const ceiling = attemptCeilingUsd(SONNET);
		const batch = runWith({
			// Must reach the gateway even though the catalog name is too long for the draw input.
			marks: [
				{
					...icon("unpriced"),
					name: "AWS Application Discovery Service Migration Evaluator Collector",
				},
				icon("next"),
			],
			store,
			concurrency: 1,
			spendCapUsd: ceiling,
			authors: { first: SONNET, retry: SONNET },
			draw: (mark, author) =>
				drawMark(
					{ accountId: "acct", token: "token", fetch },
					{
						slug: mark.slug,
						name: mark.name,
						author,
						traceId: "unpriced-draw",
						loadCatalogSvg: (slug) => Effect.succeed(slug === mark.slug ? validSvg : undefined),
					},
				),
		});
		expect(await Promise.race([reading.promise, batch])).toBeUndefined();
		await vi.advanceTimersByTimeAsync(30_000);
		expect(await batch).toMatchObject({ capped: true, pending: 2, spentUsd: ceiling });
		expect(posts).toBe(1);
		const [record] = await readRecords(store);
		expect(record?.attempts).toMatchObject([
			{ outcome: "failed", estimatedCostUsd: ceiling, logIds: ["log-1"] },
		]);
		expect(record?.attempts[0]).not.toHaveProperty("costUsd");
	} finally {
		vi.useRealTimers();
	}
});

it.each(["disconnect", "refusal", "invalid SVG", "missing source", "oversized note"] as const)(
	"distinguishes an unpriced model POST from pre-dispatch failure: %s",
	async (failure) => {
		await initializeResvg();
		const requests: (string | undefined)[] = [];
		const fetch: typeof globalThis.fetch = async (_input, init) => {
			requests.push(init?.method);
			if (failure === "disconnect") throw new TypeError("connection lost after sending");
			return Response.json(
				{ type: "error", error: { type: "invalid_request_error", message: "refused" } },
				{ status: 400 },
			);
		};
		const mark = await drawMark(
			{ accountId: "acct", token: "token", fetch },
			{
				slug: "source",
				name: "Source",
				author: SONNET,
				traceId: "dispatch-proof",
				// 257 characters, 1028 UTF-8 bytes.
				...(failure === "oversized note" ? { note: "🖍".repeat(257) } : {}),
				loadCatalogSvg: (slug) => {
					if (slug !== "source") return Effect.succeed(undefined);
					if (failure === "missing source") return Effect.die(new Error("source unreadable"));
					return Effect.succeed(failure === "invalid SVG" ? "not an SVG" : validSvg);
				},
			},
		).pipe(Effect.runPromise);
		const sent = failure === "disconnect" || failure === "refusal";
		expect({ requests, mark }).toMatchObject({
			requests: sent ? ["POST"] : [],
			mark: {
				outcome: "failed",
				logIds: [],
				estimatedCostUsd: sent ? attemptCeilingUsd(SONNET) : 0,
			},
		});
		expect(mark).not.toHaveProperty("costUsd");
	},
);

it.each(["missing", "reported"] as const)(
	"accounts for a successful draw with %s judge usage",
	async (usage) => {
		const dispatches: string[] = [];
		let authors = 0;
		const fetch: typeof globalThis.fetch = async (_url, init) => {
			const operation = JSON.parse(new Headers(init?.headers).get("cf-aig-metadata") ?? "{}") as {
				sketchiOperation?: string;
			};
			dispatches.push(`${init?.method}:${operation.sketchiOperation}`);
			if (operation.sketchiOperation === "icon-author") {
				const reply = authors++ === 0 ? { accept: false, recipe } : { accept: true, recipe: null };
				return Response.json({
					id: "msg_test",
					type: "message",
					role: "assistant",
					model: "claude-sonnet-5-5",
					content: [{ type: "text", text: JSON.stringify(reply) }],
					stop_reason: "end_turn",
					stop_sequence: null,
					usage: { input_tokens: 1, output_tokens: 1 },
				});
			}
			if (usage === "missing") return Response.json({});
			return Response.json({
				id: "chatcmpl_test",
				object: "chat.completion",
				created: 0,
				model: "gemini-3.8-flash",
				choices: [
					{
						index: 0,
						message: { role: "assistant", content: '{"logo":0}' },
						finish_reason: "stop",
					},
				],
				usage: {
					prompt_tokens: 300,
					prompt_tokens_details: { cached_tokens: 100 },
					completion_tokens: 40,
					total_tokens: 340,
				},
			});
		};
		const result = await drawMark(
			{ accountId: "acct", token: "token", fetch },
			{
				slug: "docker",
				name: "Docker",
				author: SONNET,
				traceId: "judge-usage",
				loadCatalogSvg: () => Effect.succeed(validSvg),
			},
		).pipe(Effect.runPromise);
		expect(dispatches).toEqual(["POST:icon-author", "POST:icon-author", "POST:icon-judge"]);
		expect(result).toMatchObject({ outcome: "drawn", logIds: [] });
		expect(result.estimatedCostUsd).toBeCloseTo(
			usage === "missing" ? attemptCeilingUsd(SONNET) : 0.00036225,
			9,
		);
	},
);
