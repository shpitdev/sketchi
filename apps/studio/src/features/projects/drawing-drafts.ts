import {
	IndexedDb,
	IndexedDbDatabase,
	IndexedDbTable,
	IndexedDbVersion,
} from "@effect/platform-browser";
import { Effect, Equal, Layer, Record, Semaphore, String as Str } from "effect";
import { StudioDrawing } from "./contracts";

// Version 1, out-of-line keys, and structured drawing values are the deployed
// wire. The native table encodes the row without its out-of-line key.
const DrawingDrafts = IndexedDbTable.make({ name: "drawing-drafts", schema: StudioDrawing });
const DraftDatabase = IndexedDbDatabase.make(IndexedDbVersion.make(DrawingDrafts), (query) =>
	query.createObjectStore("drawing-drafts").pipe(Effect.asVoid),
);
const draftLayer = DraftDatabase.layer("sketchi-studio").pipe(Layer.provide(IndexedDb.layerWindow));

// Each operation owns acquisition and closure. Reacquisition allows later edits
// to recover after transient browser storage denial, without a failed-layer cache.
const bestEffort = <A, E>(effect: Effect.Effect<A, E, IndexedDbDatabase.IndexedDbDatabase>) =>
	// @effect-diagnostics-next-line strictEffectProvide:off -- Each best-effort browser draft operation owns fresh scoped acquisition, transaction completion and database closure, including recovery after storage denial.
	Effect.scoped(effect.pipe(Effect.provide(draftLayer))).pipe(
		Effect.orElseSucceed(() => undefined),
		Effect.catchDefect(() => Effect.succeed(undefined)),
	);

/** A draft belongs to the drawing revision it was edited from. */
export const draftKey = (diagramId: string, revision: string) => `diagram:${diagramId}@${revision}`;

interface OlderDrawingDraft {
	readonly drawing: StudioDrawing;
	readonly key: string;
}

// Turns are shared by the whole tab, so a page also finds what the page before it is still writing.
const inTurn = Semaphore.withPermit(Semaphore.makeUnsafe(1));
const unwrittenDrafts = new Map<string, StudioDrawing | null>();
// What this tab last read or stored. Tabs share the draft of a revision, so the one stored now may be
// another tab's.
const seenDrafts = new Map<string, StudioDrawing>();

/** Reads the draft for `revision`, and any draft left from an older revision. */
export const readDrawingDrafts = (diagramId: string, revision: string) =>
	bestEffort(
		Effect.gen(function* () {
			const query = yield* DraftDatabase;
			// Drafts written before revisions use the bare key; they are offered as older.
			const base = `diagram:${diagramId}`;
			const current = draftKey(diagramId, revision);
			// The draft table declares no key type, so its keys are matched here.
			const rows = yield* query.from("drawing-drafts").select();
			let draft: StudioDrawing | undefined;
			let older: OlderDrawingDraft | undefined;
			for (const { key, ...drawing } of rows) {
				if (typeof key !== "string") continue;
				if (key === current) draft = drawing;
				else if (key === base || Str.startsWith(key, `${base}@`)) older ??= { drawing, key };
			}
			if (draft) seenDrafts.set(current, draft);
			if (older) seenDrafts.set(older.key, older.drawing);
			return { draft, older };
		}),
	).pipe(
		inTurn,
		Effect.map((drafts) => drafts ?? { draft: undefined, older: undefined }),
	);

const writeUnwrittenDrafts = Effect.suspend(() => {
	const drafts = [...unwrittenDrafts];
	unwrittenDrafts.clear();
	if (drafts.length === 0) return Effect.void;
	return bestEffort(
		Effect.gen(function* () {
			const query = yield* DraftDatabase;
			const table = query.from("drawing-drafts");
			yield* Effect.forEach(
				drafts,
				([key, drawing]) =>
					drawing
						? table.upsert({ ...drawing, key })
						: table
								.delete()
								.equals(key)
								.filter((stored) => Equal.equals(stored, seenDrafts.get(key))),
				{ discard: true },
			).pipe(query.withTransaction({ tables: ["drawing-drafts"], mode: "readwrite" }));
			for (const [key, drawing] of drafts) {
				if (drawing) seenDrafts.set(key, drawing);
				else seenDrafts.delete(key);
			}
		}),
	);
});

/**
 * Stores each draft, or drops it when it is null, even if the page is left meanwhile. All of them
 * change or none does, so a draft is never dropped before the one that replaces it is stored. One
 * that another tab has stored since is never dropped.
 */
export const keepDrafts = (drafts: Readonly<Record<string, StudioDrawing | null>>) =>
	Effect.suspend(() => {
		for (const [key, drawing] of Record.toEntries(drafts)) unwrittenDrafts.set(key, drawing);
		return inTurn(writeUnwrittenDrafts);
	}).pipe(Effect.uninterruptible);

/** Waits until the drafts kept so far are written. */
export const draftsWritten = inTurn(Effect.void);
