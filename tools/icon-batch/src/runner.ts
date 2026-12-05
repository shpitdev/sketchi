import type { IconAuthorModel } from "@sketchi/icon-draw";
import { Cause, Data, DateTime, Deferred, Effect, Result } from "effect";

import { attemptCeilingUsd, type MarkAttempt } from "./draw-mark";
import type { CatalogMark } from "./selection";
import {
	attemptCost,
	type BatchAuthor,
	type MarkRecord,
	recordCost,
	RunStore,
	type StoredAttempt,
} from "./store";

export interface RunOptions {
	readonly marks: readonly CatalogMark[];
	/** Draws in flight at once. */
	readonly concurrency: number;
	/** No draw starts once spend, with what is in flight, could pass this. */
	readonly spendCapUsd: number;
	/** First author, then a separate stronger draw if the mark is not recognized. */
	readonly authors: { readonly first: BatchAuthor; readonly retry: IconAuthorModel };
	/** A draw that dies is kept as a failed attempt charged at its ceiling. */
	readonly draw: (
		mark: CatalogMark,
		author: BatchAuthor,
		attempt: number,
	) => Effect.Effect<MarkAttempt>;
	readonly log?: (line: string) => void;
	/** The most one attempt by this author can cost; the cap holds as long as no attempt exceeds it. */
	readonly ceilingUsd?: (author: BatchAuthor, mark: CatalogMark) => number;
}

export interface RunOutcome {
	readonly settled: number;
	readonly pending: number;
	readonly spentUsd: number;
	/** Marks with a durable reservation but no outcome; their ceiling counts toward spend. */
	readonly unresolved: readonly string[];
	/** True when the spend cap left a mark unsettled. */
	readonly capped: boolean;
}

export class BatchWriteError extends Data.TaggedError("BatchWriteError")<{
	readonly message: string;
	readonly spentUsd: number;
	/** Full replacements for mark records that could not be saved. */
	readonly unwritten: readonly MarkRecord[];
	readonly cause: unknown;
}> {}

function settle(mark: CatalogMark, attempts: readonly StoredAttempt[], final: boolean): MarkRecord {
	const recognized = attempts.findIndex((attempt) => attempt.judge?.recognizable === true);
	const drawn = attempts.map((attempt) => attempt.outcome === "drawn");
	const lastDrawn = drawn.lastIndexOf(true);
	const chosen = recognized >= 0 ? recognized : lastDrawn >= 0 ? lastDrawn : undefined;
	const status =
		recognized >= 0
			? "recognized"
			: !final
				? undefined
				: lastDrawn >= 0
					? "unrecognized"
					: "failed";
	return {
		...mark,
		attempts,
		...(status === undefined ? {} : { status }),
		...(chosen === undefined ? {} : { chosen }),
	};
}

const messageOf = (cause: unknown) => (cause instanceof Error ? cause.message : String(cause));

/**
 * Draw the marks, holding each attempt's ceiling against the spend cap. Once
 * admitted, a draw and its checkpoint run uninterruptibly, so a run that is
 * interrupted or stops on a write failure still records every paid draw.
 */
export const runBatch = Effect.fn("sketchi.iconBatch.run")(function* (options: RunOptions) {
	const ceiling = options.ceilingUsd ?? ((author) => attemptCeilingUsd(author));
	const store = yield* RunStore;
	const records = yield* store.records;
	const existing = new Map(records.map((record) => [record.slug, record]));
	const marks = [...new Map(options.marks.map((mark) => [mark.slug, mark])).values()];
	const unresolved = records
		.filter((record) => record.reservation !== undefined)
		.map((record) => record.slug);
	const queue = marks.filter((mark) => {
		const record = existing.get(mark.slug);
		return record?.status === undefined && record?.reservation === undefined;
	});
	let settled = marks.filter((mark) => existing.get(mark.slug)?.status !== undefined).length;
	let spent = records.reduce((sum, record) => sum + recordCost(record), 0);
	let held = 0;
	let live = 0;
	let capped = false;
	let changed = Deferred.makeUnsafe<void>();
	let firstFailure: { readonly operation: string; readonly cause: unknown } | undefined;
	const unwritten: MarkRecord[] = [];

	const wakeClaims = () => {
		const previous = changed;
		changed = Deferred.makeUnsafe();
		Deferred.doneUnsafe(previous, Effect.void);
	};
	const stop = (operation: string, cause: unknown) => {
		if (firstFailure !== undefined) return;
		firstFailure = { operation, cause };
		wakeClaims();
	};
	const claim = Effect.fnUntraced(function* (
		reservation: number,
		restore: <A, E, R>(effect: Effect.Effect<A, E, R>) => Effect.Effect<A, E, R>,
	) {
		while (!firstFailure) {
			if (spent + held + reservation <= options.spendCapUsd) {
				held += reservation;
				live += 1;
				return true;
			}
			if (live === 0) {
				capped = true;
				return false;
			}
			// Waiting for room is the one interruptible step of an attempt.
			yield* restore(Deferred.await(changed));
		}
		return false;
	});
	const release = (reservation: number, charge: number) => {
		spent += charge;
		live -= 1;
		// Floating point residue must never make a worker wait with nobody left to wake it.
		held = live === 0 ? 0 : held - reservation;
		wakeClaims();
	};
	const save = Effect.fnUntraced(function* (record: MarkRecord) {
		const saved = yield* Effect.result(store.save(record));
		if (Result.isFailure(saved)) {
			if (record.reservation === undefined) unwritten.push(record);
			stop(
				`${record.reservation === undefined ? "mark record" : "reservation"} for ${record.slug}`,
				saved.failure,
			);
			return false;
		}
		if (record.status !== undefined) settled += 1;
		return true;
	});

	const plan: readonly BatchAuthor[] = [options.authors.first, options.authors.retry];
	/** One attempt from admission to checkpoint: the mark's attempts if it needs another, else undefined. */
	const drawAttempt = (
		mark: CatalogMark,
		author: BatchAuthor,
		previous: readonly StoredAttempt[],
	) =>
		Effect.uninterruptibleMask((restore) =>
			Effect.gen(function* () {
				const reservation = ceiling(author, mark);
				if (!(yield* claim(reservation, restore))) return undefined;
				const index = previous.length;
				const startedAt = DateTime.formatIso(yield* DateTime.now);
				const checkpoint = settle(mark, previous, false);
				// Replacing this reservation with the result is one atomic mark write. A process
				// death or failed result write leaves the ceiling charged and blocks replay.
				const reserved = yield* save({
					...checkpoint,
					reservation: { author, startedAt, ceilingUsd: reservation },
				});
				if (!reserved) {
					release(reservation, 0);
					return undefined;
				}
				if (firstFailure) {
					// A sibling closed admissions during the write. This draw never dispatched.
					const cleared = yield* save(checkpoint);
					release(reservation, cleared ? 0 : reservation);
					return undefined;
				}
				const { previews, ...stored } = yield* options.draw(mark, author, index).pipe(
					Effect.catchCause((cause): Effect.Effect<MarkAttempt> =>
						Effect.succeed({
							...(author === "source" ? {} : { author }),
							startedAt,
							outcome: "failed",
							error: { tag: "Defect", message: messageOf(Cause.squash(cause)) },
							calls: 0,
							inputTokens: 0,
							outputTokens: 0,
							cacheReadTokens: 0,
							cacheWriteTokens: 0,
							ms: 0,
							// A draw that fails without reporting dispatch is an unknown outcome.
							estimatedCostUsd: reservation,
							logIds: [],
						}),
					),
				);
				// Keep the reservation until the checkpoint finishes, even after this draw is priced.
				// Admissions see either the whole reservation or the charge, never a gap or both.
				if (previews) {
					const preview = yield* Effect.result(store.savePreviews(mark.slug, index, previews));
					if (Result.isFailure(preview)) stop(`previews for ${mark.slug}`, preview.failure);
				}
				const attempts = [...previous, stored];
				const record = settle(mark, attempts, attempts.length >= plan.length);
				// The recipe and charge are still recoverable without its preview PNGs.
				const saved = yield* save(record);
				const charge = attemptCost(stored);
				release(reservation, saved ? charge : Math.max(reservation, charge));
				options.log?.(
					`${mark.slug} ${(stored.author ?? author).replace("anthropic/claude-", "")}: ${stored.outcome === "failed" ? `failed (${stored.error?.tag})` : stored.judge?.recognizable ? "recognized" : `judge picked ${stored.judge?.picked ?? "nothing"}`} $${attemptCost(stored).toFixed(4)} ${(stored.ms / 1000).toFixed(1)}s | spent $${spent.toFixed(2)}`,
				);
				return record.status === undefined ? attempts : undefined;
			}),
		);
	const work = Effect.fnUntraced(function* (mark: CatalogMark) {
		if (firstFailure) return;
		let attempts: readonly StoredAttempt[] | undefined = existing.get(mark.slug)?.attempts ?? [];
		if (attempts.length >= plan.length || attempts.some((done) => done.judge?.recognizable)) {
			yield* save(settle(mark, attempts, true));
			return;
		}
		for (const author of plan.slice(attempts.length)) {
			attempts = yield* drawAttempt(mark, author, attempts);
			if (attempts === undefined) return;
		}
	});

	// A cap rejection doesn't stop other marks: a cheaper draw may still fit.
	// A write failure closes admissions instead of failing the traversal: already admitted
	// draws must finish and checkpoint their cost, not be interrupted as if that were a refund.
	yield* Effect.forEach(queue, work, {
		concurrency: Math.max(1, Math.floor(options.concurrency)),
		discard: true,
	});
	if (firstFailure !== undefined) {
		const { operation, cause } = firstFailure;
		const recovery =
			unwritten.length === 0 ? "" : " Reconcile unwritten mark records before resuming.";
		return yield* new BatchWriteError({
			message: `Could not save ${operation}: ${messageOf(cause)}. Accounted $${spent.toFixed(4)}.${recovery}`,
			spentUsd: spent,
			unwritten,
			cause,
		});
	}
	return {
		settled,
		pending: marks.length - settled,
		spentUsd: spent,
		unresolved,
		capped: capped && settled < marks.length,
	} satisfies RunOutcome;
});
