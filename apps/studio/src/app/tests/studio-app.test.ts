// @vitest-environment jsdom
import { expect, it } from "@effect/vitest";
import { Effect, Layer } from "effect";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import { TestClock } from "effect/testing";
import { Router } from "effect/ui";
import { HtmlLocator, HtmlPlay, TestMediaQueries } from "effect/ui/html/testing";
import { Locator, TestHost } from "effect/ui/testing";
import { IDBFactory, IDBKeyRange, IDBObjectStore } from "fake-indexeddb";
import { beforeEach, vi } from "vitest";

import { PageRoute, routerOptions } from "../page-route";
import { StudioApp } from "../studio-app";

const drawingOf = (text: string) => ({
	appState: {},
	elements: [{ height: 20, id: text, text, type: "text", width: 80, x: 0, y: 0 }],
	files: {},
});

/** The part of Studio's API one saved diagram needs. */
function fakeApi() {
	const saves: { readonly drawing: unknown; readonly openedRevision: string | null }[] = [];
	const stored = { drawing: drawingOf("First"), revision: "rev_first" };
	const answers = {
		auth: { message: "Anonymous", status: "anonymous" },
		ok: true,
		session: { kind: "anonymous" },
	};
	const diagram = () => ({
		artifactId: "artifact",
		createdAt: "2026-12-24",
		drawingRevision: stored.revision,
		editUrl: "/diagrams/dia_test/edit",
		id: "dia_test",
		projectId: "proj_test",
		reviewUrl: "/diagrams/dia_test",
		source: { artifactId: "artifact", kind: "playground-artifact" },
		title: "Test diagram",
		updatedAt: "2026-12-24",
	});
	const project = {
		createdAt: "2026-12-24",
		diagramCount: 1,
		id: "proj_test",
		source: { artifactId: "artifact", kind: "playground-artifact" },
		title: "Test diagram",
		updatedAt: "2026-12-24",
	};
	const client = HttpClient.make((request, url) =>
		Effect.sync(() => {
			if (request.method === "PUT" && request.body._tag === "Uint8Array") {
				const drawing: unknown = JSON.parse(new TextDecoder().decode(request.body.body));
				saves.push({ drawing, openedRevision: url.searchParams.get("openedRevision") });
			}
			const isDrawing = request.method === "GET" && url.pathname.endsWith("/drawing");
			return HttpClientResponse.fromWeb(
				request,
				Response.json({
					...answers,
					...(isDrawing ? { drawing: stored.drawing } : { diagram: diagram(), project }),
				}),
			);
		}),
	).pipe(HttpClient.mapRequestInput(HttpClientRequest.prependUrl("http://studio.test")));
	return { layer: Layer.succeed(HttpClient.HttpClient, client), saves, stored };
}

const canvas = Locator.attr("class", /sketchi-editor-surface/u);

/** Waits for storage too, which answers in its own time: `settle` alone gives up on it. */
const everythingSettles = Effect.gen(function* () {
	const host = yield* TestHost.TestHost;
	yield* TestHost.settle.pipe(Effect.repeat({ until: () => host.pending().length === 0 }));
});

const openEditorIn = Effect.fnUntraced(function* (app: typeof StudioApp, route: typeof PageRoute) {
	const play = yield* HtmlPlay.make(app, Router.props(route));
	const router = yield* Router.Router;
	const canvasOpens = Effect.andThen(everythingSettles, play.expect(canvas).toExist());
	yield* canvasOpens;
	return {
		back: Effect.andThen(router.back, canvasOpens),
		discard: play.click(HtmlLocator.role("button", { name: "Discard" })),
		nudge: Effect.andThen(
			play.keydown(canvas, "a", { ctrl: true }),
			play.keydown(canvas, "ArrowRight"),
		),
		restore: play.click(HtmlLocator.role("button", { name: "Restore" })),
		save: Effect.andThen(play.press("s", { ctrl: true }), everythingSettles),
		undo: play.keydown(canvas, "z", { ctrl: true }),
		view: Effect.andThen(router.navigate("/diagrams/dia_test"), TestHost.settle),
	};
});
const openEditor = openEditorIn(StudioApp, PageRoute);
type Editor = Effect.Success<typeof openEditor>;

const provideBrowser = (api: ReturnType<typeof fakeApi>, options = routerOptions) =>
	Effect.provide(
		Layer.mergeAll(
			Router.memory({ ...options, url: "/diagrams/dia_test/edit" }),
			TestMediaQueries.layer,
			api.layer,
		).pipe(Layer.provideMerge(TestHost.layer())),
	);

/** What a tab keeps over a reload. A duplicated tab starts with a copy. */
class TabSession extends Map<string, string> {
	readonly getItem = (key: string) => this.get(key) ?? null;
	readonly removeItem = (key: string) => void this.delete(key);
	readonly setItem = (key: string, value: string) => void this.set(key, value);
}

/** Loads the page in a tab and leaves it again, as a reload does before it opens the next page. */
const inTab = Effect.fnUntraced(function* <E, R>(
	api: ReturnType<typeof fakeApi>,
	tab: TabSession,
	use: (editor: Editor) => Effect.Effect<unknown, E, R>,
) {
	const outer = { addEventListener, sessionStorage };
	const page = new EventTarget();
	vi.stubGlobal("addEventListener", page.addEventListener.bind(page));
	vi.stubGlobal("sessionStorage", tab);
	vi.resetModules();
	const route = yield* Effect.promise(() => import("../page-route"));
	const app = yield* Effect.promise(() => import("../studio-app"));
	yield* openEditorIn(app.StudioApp, route.PageRoute).pipe(
		Effect.flatMap(use),
		Effect.andThen(everythingSettles),
		provideBrowser(api, route.routerOptions),
	);
	page.dispatchEvent(new Event("pagehide"));
	vi.stubGlobal("addEventListener", outer.addEventListener);
	vi.stubGlobal("sessionStorage", outer.sessionStorage);
});

const storedKeys = Effect.callback<readonly IDBValidKey[]>((resume) => {
	const request = indexedDB.open("sketchi-studio", 1);
	request.onsuccess = () => {
		const keys = request.result
			.transaction("drawing-drafts")
			.objectStore("drawing-drafts")
			.getAllKeys();
		keys.onsuccess = () => resume(Effect.succeed(keys.result));
	};
});

/** Stores a draft as a page of the last release does. */
const storeDraft = (text: string, revision: string) =>
	Effect.callback<IDBDatabase>((resume) => {
		const request = indexedDB.open("sketchi-studio", 1);
		request.onupgradeneeded = () => request.result.createObjectStore("drawing-drafts");
		request.onsuccess = () => {
			const storage = request.result;
			const storing = storage.transaction("drawing-drafts", "readwrite");
			storing.objectStore("drawing-drafts").put(drawingOf(text), `diagram:dia_test@${revision}`);
			storing.oncomplete = () => resume(Effect.succeed(storage));
		};
	});

/** Makes all other work on the drafts wait until the function it returns is called. */
function blockDrafts(storage: IDBDatabase) {
	const drafts = storage.transaction("drawing-drafts", "readwrite").objectStore("drawing-drafts");
	let isBlocked = true;
	const block = () => {
		if (isBlocked) drafts.get("nothing").onsuccess = block;
	};
	block();
	return () => {
		isBlocked = false;
	};
}

beforeEach(() => {
	// What jsdom lacks. Every test starts with empty storage.
	sessionStorage.clear();
	Object.assign(document, { fonts: new Set() });
	vi.stubGlobal(
		"FontFace",
		class {
			constructor(readonly family: string) {}
		},
	);
	vi.stubGlobal("IDBKeyRange", IDBKeyRange);
	vi.stubGlobal("indexedDB", new IDBFactory());
});

it.effect("opens the newest saved drawing on Back, and saves over that one", () => {
	const api = fakeApi();
	return Effect.gen(function* () {
		const editor = yield* openEditor;
		yield* editor.view;
		Object.assign(api.stored, { drawing: drawingOf("Second"), revision: "rev_second" });
		yield* editor.back;
		yield* editor.nudge;
		yield* editor.save;
		expect(api.saves).toMatchObject([
			{
				drawing: { elements: [{ text: "Second", x: 5 }] },
				openedRevision: "rev_second",
			},
		]);
	}).pipe(provideBrowser(api));
});

it.effect.each([
	{
		draft: "the last of two edits",
		edit: ({ nudge }: Editor) => Effect.andThen(nudge, nudge),
		saved: { text: "First", x: 10 },
	},
	{
		draft: "no undone edit",
		edit: ({ nudge, undo }: Editor) => Effect.andThen(nudge, undo),
		saved: null,
	},
	{
		draft: "a restored older draft",
		edit: ({ nudge, restore }: Editor) => Effect.andThen(nudge, restore),
		saved: { text: "Older", x: 0 },
	},
])("keeps $draft when the editor is left while storage is slow", ({ edit, saved }) => {
	const api = fakeApi();
	return Effect.gen(function* () {
		const storage = yield* storeDraft("Older", "rev_older");
		const editor = yield* openEditor;
		const unblock = blockDrafts(storage);
		yield* edit(editor);
		yield* editor.view;
		unblock();
		yield* editor.back;
		yield* editor.save;
		expect(api.saves).toMatchObject(
			saved ? [{ drawing: { elements: [saved] }, openedRevision: "rev_first" }] : [],
		);
	}).pipe(provideBrowser(api));
});

it.effect("keeps an older draft when storage refuses to write the restored one", () => {
	const api = fakeApi();
	return Effect.gen(function* () {
		yield* storeDraft("Older", "rev_older");
		const editor = yield* openEditor;
		vi.spyOn(IDBObjectStore.prototype, "put").mockImplementationOnce(() => {
			throw new DOMException("Storage is full.", "QuotaExceededError");
		});
		yield* editor.restore;
		yield* editor.view;
		yield* editor.back;
		yield* editor.restore;
		yield* editor.save;
		expect(api.saves).toMatchObject([{ drawing: { elements: [{ text: "Older" }] } }]);
	}).pipe(provideBrowser(api));
});

it.effect("keeps the draft another tab stored when an earlier save succeeds", () => {
	const api = fakeApi();
	return Effect.gen(function* () {
		const editor = yield* openEditor;
		yield* editor.nudge;
		yield* everythingSettles;
		yield* storeDraft("Other tab", "rev_first");
		api.stored.revision = "rev_second";
		yield* editor.save;
		yield* editor.view;
		yield* editor.back;
		yield* editor.restore;
		yield* editor.save;
		expect(api.saves).toMatchObject([
			{ drawing: { elements: [{ text: "First", x: 5 }] }, openedRevision: "rev_first" },
			{ drawing: { elements: [{ text: "Other tab" }] }, openedRevision: "rev_second" },
		]);
	}).pipe(provideBrowser(api));
});

it.effect.each([
	{
		other: "edits the same revision",
		act: ({ nudge }: Editor) => Effect.andThen(nudge, nudge),
		tabFrom: () => new TabSession(),
	},
	{
		other: "goes on from them and saves",
		act: ({ nudge, save }: Editor) => Effect.andThen(nudge, save),
		tabFrom: () => new TabSession(),
	},
	{
		other: "is its duplicate and edits",
		act: ({ nudge }: Editor) => nudge,
		tabFrom: (tab: TabSession) => new TabSession(tab),
	},
])("gives a tab its own changes back when another tab $other", ({ act, tabFrom }) => {
	const api = fakeApi();
	return Effect.gen(function* () {
		const tab = new TabSession();
		yield* inTab(api, tab, ({ nudge }) =>
			Effect.gen(function* () {
				yield* nudge;
				yield* everythingSettles;
				yield* inTab(api, tabFrom(tab), act);
			}),
		);
		yield* inTab(api, tab, ({ save }) => save);
		expect(api.saves.at(-1)).toMatchObject({ drawing: { elements: [{ text: "First", x: 5 }] } });
	});
});

it.effect.each(["discard", "restore"] as const)(
	"still offers a reloading tab its older draft after another tab chose to %s it",
	(choice) => {
		const api = fakeApi();
		return Effect.gen(function* () {
			const tab = new TabSession();
			yield* inTab(api, tab, ({ nudge }) => nudge);
			Object.assign(api.stored, { drawing: drawingOf("Second"), revision: "rev_second" });
			yield* inTab(api, new TabSession(), (editor) => editor[choice]);
			yield* inTab(api, tab, ({ restore, save }) => Effect.andThen(restore, save));
			expect(api.saves).toMatchObject([
				{ drawing: { elements: [{ text: "First", x: 5 }] }, openedRevision: "rev_second" },
			]);
		});
	},
);

it.effect.each([
	{ duplicate: "an untouched", edit: () => Effect.void, x: 5 },
	{ duplicate: "an edited", edit: ({ nudge }: Editor) => nudge, x: 10 },
])(
	"keeps $duplicate duplicate's changes, and only there, when the original undoes them",
	(kept) => {
		const api = fakeApi();
		return Effect.gen(function* () {
			const original = new TabSession();
			let duplicate = new TabSession();
			yield* inTab(api, original, ({ nudge, undo }) =>
				Effect.gen(function* () {
					yield* nudge;
					yield* everythingSettles;
					duplicate = new TabSession(original);
					yield* inTab(api, duplicate, kept.edit);
					yield* undo;
				}),
			);
			yield* inTab(api, original, ({ save }) => save);
			expect(api.saves).toEqual([]);
			yield* inTab(api, duplicate, ({ save }) => save);
			expect(api.saves).toMatchObject([{ drawing: { elements: [{ text: "First", x: kept.x }] } }]);
		});
	},
);

it.effect("opens a closed tab's changes in the next one, and leaves no copies behind", () => {
	const api = fakeApi();
	return Effect.gen(function* () {
		const tab = new TabSession();
		yield* inTab(api, tab, ({ nudge }) => nudge);
		yield* inTab(api, tab, () => Effect.void);
		expect(yield* storedKeys).toHaveLength(1);
		yield* inTab(api, new TabSession(), ({ save }) => save);
		yield* inTab(api, new TabSession(), ({ save }) => save);
		expect(api.saves).toMatchObject([{ drawing: { elements: [{ text: "First", x: 5 }] } }]);
		yield* TestClock.adjust("8 days");
		yield* inTab(api, new TabSession(), () => Effect.void);
		expect(yield* storedKeys).toEqual([]);
	});
});
