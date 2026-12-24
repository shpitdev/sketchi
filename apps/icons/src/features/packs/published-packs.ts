import { Array, Duration, Effect, Layer, Option, Schema } from "effect";
import { Command, Component, Query } from "effect/ui";

import { IconQueryError, loadPublished, retryOnce } from "../browser/query";
import { PackIcon, packIconsPath, PackSummary, PublishedPackIcons } from "./packs";
import { PackExcalidrawState } from "./publication";

/** For these pages only. The public pack list is `PACK_INDEX_PATH`. */
export const PACK_SHELF_PATH = "/_pack-shelf";

export const PackShelfContents = Schema.Struct({
	excalidraw: Schema.Record(Schema.String, PackExcalidrawState),
	packs: Schema.Array(PackSummary),
});

export const findOnShelf =
	(packId: string) =>
	({ excalidraw, packs }: typeof PackShelfContents.Type) => {
		const state = excalidraw[packId];
		return Array.findFirst(packs, ({ id }) => id === packId).pipe(
			Option.map((pack) => ({ ...(state && { excalidraw: state }), pack })),
			Option.getOrNull,
		);
	};

export class ShelvedPacks extends Query.Service<ShelvedPacks>()("icons/ShelvedPacks", {
	success: PackShelfContents,
	error: IconQueryError,
	staleTime: Duration.minutes(1),
}) {
	static readonly browserLayer = this.toLayer(() =>
		loadPublished(PACK_SHELF_PATH, "The icon packs", PackShelfContents),
	);
}

const { count, id, name } = PackSummary.fields;
const ShelvedPackContents = Schema.Struct({
	excalidraw: Schema.optionalKey(PackExcalidrawState),
	pack: Schema.Struct({ count, id, name }),
});

/** One pack without its preview, or `null` when no pack has that id. */
export class ShelvedPack extends Query.Service<ShelvedPack>()("icons/ShelvedPack", {
	args: { id: Schema.String },
	success: Schema.NullOr(ShelvedPackContents),
	error: IconQueryError,
	staleTime: Duration.minutes(1),
}) {
	static readonly browserLayer = this.toLayer(({ id }) =>
		Effect.map(ShelvedPacks.get({}), findOnShelf(id)),
	);
}

/** A whole pack. The browser asks for it once a scroll needs it. */
export class PackIcons extends Query.Service<PackIcons>()("icons/PackIcons", {
	args: { id: Schema.String },
	success: Schema.Array(PackIcon),
	error: IconQueryError,
	staleTime: Duration.infinity,
	server: false,
}) {
	static readonly layer = this.toLayer(({ id }) => loadPackIcons(id));
}

/**
 * What a pack page opens with. The server sends the first rows; a browser that opens the page from
 * another one has the whole pack to show.
 */
export class FirstPackIcons extends Query.Service<FirstPackIcons>()("icons/FirstPackIcons", {
	args: { id: Schema.String },
	success: Schema.Array(PackIcon),
	error: IconQueryError,
	staleTime: Duration.infinity,
}) {
	static readonly browserLayer = this.toLayer(({ id }) => PackIcons.get({ id })).pipe(
		Layer.provide(PackIcons.layer),
	);
}

export const loadPackIcons = (packId: string) =>
	loadPublished(packIconsPath(packId), "Pack icons", PublishedPackIcons).pipe(
		Effect.retry(retryOnce),
	);

export const RefetchPackShelf = Command.make("RefetchPackShelf", {}, () =>
	Query.invalidate(ShelvedPacks, ShelvedPack).pipe(Effect.as(Component.noop)),
);

export const RefetchPackPage = Command.make("RefetchPackPage", {}, () =>
	Query.invalidate(ShelvedPacks, ShelvedPack, FirstPackIcons, PackIcons).pipe(
		Effect.as(Component.noop),
	),
);
