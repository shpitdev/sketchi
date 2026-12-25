import {
	IndexedDb,
	IndexedDbDatabase,
	IndexedDbTable,
	IndexedDbVersion,
} from "@effect/platform-browser";
import {
	Array,
	Clock,
	Duration,
	Effect,
	Equal,
	Layer,
	Option,
	Order,
	Record,
	Schema,
	Semaphore,
	String as Str,
} from "effect";
import { SecureRandom } from "effect/crypto";
import { StudioDrawing } from "./contracts";

// Version 1, out-of-line keys, and structured drawing values are the deployed
// wire. The native table encodes the row without its out-of-line key.
const DrawingDrafts = IndexedDbTable.make({
	name: "drawing-drafts",
	schema: Schema.Struct({
		...StudioDrawing.fields,
		/** When another tab had the same changes to go on from. Since then only its own tab opens this. */
		copiedAt: Schema.optionalKey(Schema.Number),
		storedAt: Schema.optionalKey(Schema.Number),
	}),
});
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
const diagramOf = (key: string) => Str.split(key, "@")[0];

const LAST_PAGE = "last-draft-page";

let thisPage: { readonly holder: string; readonly previous: string | null } | undefined;

/**
 * This load of the app. It stores a draft as `<draft key>#<holder>`, so no tab replaces what another
 * stored. `previous` is the page it replaced for good, as a reload does. A duplicated tab has none.
 */
const draftPage = () => {
	if (thisPage) return thisPage;
	const holder = SecureRandom.uuidV4Unsafe();
	const previous = sessionStorage.getItem(LAST_PAGE);
	sessionStorage.removeItem(LAST_PAGE);
	window.addEventListener("pagehide", ({ persisted }) => {
		// Back can still show a persisted page, with its changes.
		if (!persisted) sessionStorage.setItem(LAST_PAGE, holder);
	});
	thisPage = { holder, previous };
	return thisPage;
};

const inOneTransaction = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
	Effect.flatMap(DraftDatabase, (query) =>
		effect.pipe(query.withTransaction({ tables: ["drawing-drafts"], mode: "readwrite" })),
	);

/** The drafts of one diagram, newest first. */
const storedDrafts = Effect.fnUntraced(function* (diagram: string) {
	const query = yield* DraftDatabase;
	const rows = yield* (
		query
			.from("drawing-drafts")
			.select()
			// The table declares no key type, so its bounds are typed `never`.
			.between(diagram as never, `${diagram}A` as never)
	);
	const drafts = Array.flatMap(rows, (row) => {
		const { copiedAt, key: rowKey, storedAt, ...drawing } = row;
		if (typeof rowKey !== "string") return [];
		// Drafts stored before tabs kept their own have no holder. The oldest have no revision either.
		const [key, holder = ""] = Str.split(rowKey, "#");
		if (key !== diagram && !Str.startsWith(key, `${diagram}@`)) return [];
		return [{ copiedAt, drawing, holder, key, row: { ...row, key: rowKey }, storedAt }];
	});
	// The last release stored no time. A tab still open from then cannot name its draft, so it goes first.
	return Array.sortWith(drafts, ({ storedAt = Infinity }) => -storedAt, Order.Number);
});
type StoredDraft = Effect.Success<ReturnType<typeof storedDrafts>>[number];

/** Takes over what this tab stored before a reload. A duplicated tab gets a copy instead. */
const takeOver = Effect.fnUntraced(function* (stored: StoredDraft, now: number) {
	const { copiedAt, holder, key, row } = stored;
	const page = draftPage();
	if (holder === page.holder) return;
	const isGone = holder === page.previous;
	const isCopy = copiedAt !== undefined || !isGone;
	const table = (yield* DraftDatabase).from("drawing-drafts");
	yield* table.upsert({
		...row,
		...(isCopy && { copiedAt: now }),
		key: `${key}#${page.holder}`,
	});
	if (isGone) yield* table.delete().equals(row.key);
});

// Turns are shared by the whole tab, so a page also finds what the page before it is still writing.
const inTurn = Semaphore.withPermit(Semaphore.makeUnsafe(1));
const unwrittenDrafts = new Map<string, StudioDrawing | null>();
// What the editor opened, until it changes. Another tab may have the same changes.
const openedDrafts = new Map<string, StudioDrawing>();

// A copy waits this long for its tab to come back, from another site or with the browser.
const COPY_LIFETIME = Duration.toMillis("7 days");

/** Reads the draft for `revision`, and any draft left from an older revision. */
export const readDrawingDrafts = (diagramId: string, revision: string) =>
	Effect.suspend(() => {
		const diagram = `diagram:${diagramId}`;
		const current = draftKey(diagramId, revision);
		let found: Record<"draft" | "older", StoredDraft | undefined> = {
			draft: undefined,
			older: undefined,
		};
		return bestEffort(
			Effect.gen(function* () {
				const { holder: thisHolder, previous } = draftPage();
				const now = yield* Clock.currentTimeMillis;
				const table = (yield* DraftDatabase).from("drawing-drafts");
				// The row this tab stored or dropped last. A duplicated tab starts with it too.
				const [lastKey, lastHolder] = Str.split(sessionStorage.getItem(diagram) ?? "", "#");
				const own = yield* inOneTransaction(
					Effect.gen(function* () {
						const stored = yield* storedDrafts(diagram);
						const owner = Array.findFirst([thisHolder, previous, lastHolder], (page) =>
							Array.some(stored, ({ holder }) => holder === page),
						).pipe(Option.getOrUndefined);
						const own = Array.filter(stored, ({ holder }) => holder === owner);
						const choices = [
							...own,
							// A tab that undid its changes to this revision is not given another's instead.
							...Array.filter(
								stored,
								({ copiedAt, key }) =>
									copiedAt === undefined && (key !== current || key !== lastKey),
							),
						];
						const first = (isCurrent: boolean) =>
							Option.getOrUndefined(
								Array.findFirst(choices, ({ key }) => (key === current) === isCurrent),
							);
						found = { draft: first(true), older: first(false) };
						for (const draft of stored) {
							const { copiedAt = now, row } = draft;
							if (own.includes(draft)) yield* takeOver(draft, now);
							else if (copiedAt < now - COPY_LIFETIME) yield* table.delete().equals(row.key);
						}
						return own;
					}),
				);
				if (own.length > 0) sessionStorage.setItem(diagram, `${lastKey}#${thisHolder}`);
			}),
		).pipe(
			Effect.map(() => {
				openedDrafts.clear();
				for (const opened of [found.draft, found.older])
					if (opened) openedDrafts.set(opened.key, opened.drawing);
				return found;
			}),
		);
	}).pipe(inTurn);

const writeUnwrittenDrafts = Effect.suspend(() => {
	const drafts = [...unwrittenDrafts];
	unwrittenDrafts.clear();
	if (drafts.length === 0) return Effect.void;
	return bestEffort(
		Effect.gen(function* () {
			const { holder } = draftPage();
			const now = yield* Clock.currentTimeMillis;
			const table = (yield* DraftDatabase).from("drawing-drafts");
			yield* inOneTransaction(
				Effect.gen(function* () {
					for (const [key, drawing] of drafts) {
						const opened = openedDrafts.get(key);
						for (const other of opened ? yield* storedDrafts(diagramOf(key)) : [])
							// The changes went on here, but a tab that has them may be open, or only reloading.
							if (other.holder !== holder && Equal.equals(other.drawing, opened))
								yield* table.upsert({ ...other.row, copiedAt: now });
						const rowKey = `${key}#${holder}`;
						if (drawing) yield* table.upsert({ ...drawing, key: rowKey, storedAt: now });
						else yield* table.delete().equals(rowKey);
					}
				}),
			);
			for (const [key] of drafts) {
				openedDrafts.delete(key);
				sessionStorage.setItem(diagramOf(key), `${key}#${holder}`);
			}
		}),
	);
});

/**
 * Stores each draft, or drops it when it is null, even if the page is left meanwhile. All of them
 * change or none does, so a draft is never dropped before the one that replaces it is stored.
 */
export const keepDrafts = (drafts: Readonly<Record<string, StudioDrawing | null>>) =>
	Effect.suspend(() => {
		for (const [key, drawing] of Record.toEntries(drafts)) unwrittenDrafts.set(key, drawing);
		return inTurn(writeUnwrittenDrafts);
	}).pipe(Effect.uninterruptible);

/** Waits until the drafts kept so far are written. */
export const draftsWritten = inTurn(Effect.void);
