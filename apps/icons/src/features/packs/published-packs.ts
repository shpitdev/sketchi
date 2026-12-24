import { Array, Duration, Effect, Option, Schema } from "effect";
import { Command, Component, Query } from "effect/ui";

import { IconQueryError, loadPublished, retryOnce } from "../browser/query";
import { PackIcon, packIconsPath, PackSummary, PublishedPackIcons } from "./packs";
import { PackExcalidrawState } from "./publication";

export const PACK_SHELF_PATH = "/api/packs";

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

/** The server answers with the first rows only, unless asked for the whole pack. */
export class PackIcons extends Query.Service<PackIcons>()("icons/PackIcons", {
	args: { id: Schema.String, isWhole: Schema.Boolean },
	success: Schema.Array(PackIcon),
	error: IconQueryError,
	staleTime: Duration.infinity,
}) {
	static readonly browserLayer = this.toLayer(({ id }) => loadPackIcons(id));
}

export const loadPackIcons = (packId: string) =>
	loadPublished(packIconsPath(packId), "Pack icons", PublishedPackIcons).pipe(
		Effect.retry(retryOnce),
	);

export const RefetchPackShelf = Command.make("RefetchPackShelf", {}, () =>
	Query.invalidate(ShelvedPacks, ShelvedPack).pipe(Effect.as(Component.noop)),
);

export const RefetchPackIcons = Command.make("RefetchPackIcons", {}, () =>
	Query.invalidate(PackIcons).pipe(Effect.as(Component.noop)),
);
