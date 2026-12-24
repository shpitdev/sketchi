import { env, waitUntil } from "cloudflare:workers";
import { Effect, Layer } from "effect";
import { HttpRouter, HttpServerResponse } from "effect/http";

import { rememberForIsolate } from "../../shared/remember-for-isolate";
import { loadPublished } from "../browser/query";
import { PACK_INDEX_PATH, PublishedPackIndex } from "./packs";
import { loadPackExcalidrawStates } from "./publication.server";
import {
	findOnShelf,
	loadPackIcons,
	PACK_SHELF_PATH,
	PackIcons,
	PackShelfContents,
	ShelvedPack,
	ShelvedPacks,
} from "./published-packs";

const FIRST_ROWS = 24;

const loadPackIndex = rememberForIsolate((path: string) =>
	loadPublished(path, "The pack index", PublishedPackIndex),
);

const loadShelf = Effect.gen(function* () {
	const packs = yield* loadPackIndex(PACK_INDEX_PATH);
	return { excalidraw: yield* loadPackExcalidrawStates(env, packs, { waitUntil }), packs };
});

const loadFirstRows = rememberForIsolate((packId: string) =>
	Effect.map(loadPackIcons(packId), (icons) => icons.slice(0, FIRST_ROWS)),
);

export const publishedPacksServerLayer = Layer.mergeAll(
	ShelvedPacks.toLayer(() => loadShelf),
	// `ShelvedPacks.get` would send the whole shelf along with the page.
	ShelvedPack.toLayer(({ id }) => Effect.map(loadShelf, findOnShelf(id))),
	PackIcons.toLayer(({ id, isWhole }) => (isWhole ? loadPackIcons(id) : loadFirstRows(id))),
);

export const packShelfRoute = HttpRouter.add(
	"GET",
	PACK_SHELF_PATH,
	Effect.flatMap(loadShelf, HttpServerResponse.schemaJson(PackShelfContents)),
);
