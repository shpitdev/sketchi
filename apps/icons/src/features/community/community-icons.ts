import type { CommunityIconResult } from "@sketchi/community-icons/http-api";
import { IconRecipeSchema } from "@sketchi/drawing";
import { Duration, Effect, Layer, Option, Schema, String } from "effect";
import { HttpClient, HttpClientResponse } from "effect/http";
import { Command, Component, Query } from "effect/ui";

import { IconQueryError } from "../browser/query";

/** What the pages read from the community API. Its contract module would bring `HttpApi` along. */
export const CommunityIconEntry = Schema.Struct({
	createdAt: Schema.String,
	name: Schema.String,
	recipe: IconRecipeSchema,
	slug: Schema.String,
}) satisfies Schema.Codec<Partial<CommunityIconResult>, unknown>;
export interface CommunityIconEntry extends Schema.Schema.Type<typeof CommunityIconEntry> {}

const CommunityIconPage = Schema.Struct({
	nextCursor: Schema.optionalKey(Schema.String),
	results: Schema.Array(CommunityIconEntry),
});

const API_PATH = "/api/community";
const FRESH_FOR = Duration.seconds(30);

export const bareSlug = String.replace(/^community\//u, "");

const unavailable = (what: string) => (cause: { readonly message: string } | number) =>
	new IconQueryError({
		message:
			typeof cause === "number" ? `${what} returned HTTP ${cause}.` : `${what} could not be read.`,
	});

export class CommunityIcons extends Query.InfiniteService<CommunityIcons>()(
	"icons/CommunityIcons",
	{
		args: { search: Schema.String },
		page: CommunityIconPage,
		items: (page) => page.results,
		key: (icon) => icon.slug,
		error: IconQueryError,
		cursor: Schema.String,
		next: (lastPage) => Option.fromNullishOr(lastPage.nextCursor),
		staleTime: FRESH_FOR,
	},
) {
	static readonly layer = this.toLayer(({ search }, cursor) =>
		Effect.gen(function* () {
			const failure = unavailable("Community icons");
			const response = yield* HttpClient.get(API_PATH, {
				urlParams: {
					...(search && { q: search }),
					...(Option.isSome(cursor) && { cursor: cursor.value }),
				},
			}).pipe(Effect.mapError(failure));
			if (response.status !== 200) return yield* Effect.fail(failure(response.status));
			return yield* HttpClientResponse.schemaBodyJson(CommunityIconPage)(response).pipe(
				Effect.mapError(failure),
			);
		}),
	);
}

/** One icon by its address, or `null` when it is not published. */
export class CommunityIcon extends Query.Service<CommunityIcon>()("icons/CommunityIcon", {
	args: { slug: Schema.String },
	success: Schema.NullOr(CommunityIconEntry),
	error: IconQueryError,
	staleTime: FRESH_FOR,
}) {
	static readonly layer = this.toLayer(({ slug }) =>
		Effect.gen(function* () {
			const failure = unavailable("Community icon");
			const response = yield* HttpClient.get(
				`${API_PATH}/${encodeURIComponent(bareSlug(slug))}`,
			).pipe(Effect.mapError(failure));
			if (response.status === 404) return null;
			if (response.status !== 200) return yield* Effect.fail(failure(response.status));
			return yield* HttpClientResponse.schemaBodyJson(CommunityIconEntry)(response).pipe(
				Effect.mapError(failure),
			);
		}),
	);
}

export const communityIconsLayer = Layer.mergeAll(CommunityIcons.layer, CommunityIcon.layer);

export const RefetchCommunityIcons = Command.make("RefetchCommunityIcons", {}, () =>
	Query.invalidate(CommunityIcons, CommunityIcon).pipe(Effect.as(Component.noop)),
);
