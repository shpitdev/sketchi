import {
	IndexedDb,
	IndexedDbDatabase,
	IndexedDbTable,
	IndexedDbVersion,
} from "@effect/platform-browser";
import { Effect, Layer, Stream, String as Str } from "effect";
import { Atom } from "effect/reactivity";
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
function drawingDraftKey(diagramId: string, revision: string | undefined): string {
	return revision === undefined ? `diagram:${diagramId}` : `diagram:${diagramId}@${revision}`;
}

interface OlderDrawingDraft {
	readonly drawing: StudioDrawing;
	readonly key: string;
}

/** Reads the draft for `revision`, and any draft left from an older revision. */
export const readDrawingDrafts = (diagramId: string, revision: string | undefined) =>
	bestEffort(
		Effect.gen(function* () {
			const query = yield* DraftDatabase;
			const base = drawingDraftKey(diagramId, undefined);
			const current = drawingDraftKey(diagramId, revision);
			// The draft table declares no key type, so its keys are matched here.
			const rows = yield* query.from("drawing-drafts").select();
			let draft: StudioDrawing | undefined;
			let older: OlderDrawingDraft | undefined;
			for (const { key, ...drawing } of rows) {
				if (typeof key !== "string") continue;
				if (key === current) draft = drawing;
				else if (key === base || Str.startsWith(key, `${base}@`)) older ??= { drawing, key };
			}
			return { draft, older };
		}),
	).pipe(Effect.map((drafts) => drafts ?? { draft: undefined, older: undefined }));

const deleteDraftAt = (key: string) =>
	bestEffort(
		Effect.gen(function* () {
			const query = yield* DraftDatabase;
			yield* query
				.from("drawing-drafts")
				.delete()
				.equals(key)
				.pipe(query.withTransaction({ tables: ["drawing-drafts"], mode: "readwrite" }));
		}),
	);

export const deleteDrawingDraft = (diagramId: string, revision: string | undefined) =>
	deleteDraftAt(drawingDraftKey(diagramId, revision));

export const discardedDrawingDraft = Atom.fn((key: string) =>
	Stream.fromEffect(deleteDraftAt(key)),
).pipe(Atom.setIdleTTL(0), Atom.withServerValueInitial);

/** Native mutation replacement interrupts the preceding transaction. Clear uses
 * that same owner; withTransaction awaits commit instead of request success. */
export const drawingDraft = Atom.family((diagramId: string) =>
	Atom.fn(
		({
			drawing,
			revision,
		}: {
			readonly drawing: StudioDrawing | undefined;
			readonly revision: string | undefined;
		}) =>
			Stream.fromEffect(
				bestEffort(
					Effect.gen(function* () {
						const query = yield* DraftDatabase;
						const drafts = query.from("drawing-drafts");
						const key = drawingDraftKey(diagramId, revision);
						yield* (
							drawing === undefined
								? drafts.delete().equals(key)
								: drafts.upsert({ ...drawing, key })
						).pipe(query.withTransaction({ tables: ["drawing-drafts"], mode: "readwrite" }));
					}),
				),
			),
	).pipe(Atom.setIdleTTL(0), Atom.withServerValueInitial),
);
