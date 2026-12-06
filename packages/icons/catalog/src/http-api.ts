import { Schema, SchemaGetter } from "effect";
import { HttpApi, HttpApiEndpoint, HttpApiGroup, HttpApiSchema } from "effect/http-api";
import { SketchiIcon } from "./manifest";

const icon = SketchiIcon.fields;
// Field order is the response's key order, which encoding keeps.
export const IconSearchResult = Schema.Struct({
	aliases: icon.aliases,
	collection: icon.collection,
	colorMode: icon.colorMode,
	detailUrl: Schema.String,
	svgUrl: Schema.String,
	keywords: icon.keywords,
	name: icon.name,
	onDark: icon.onDark,
	onLight: icon.onLight,
	slug: icon.slug,
});
export const IconDetail = Schema.Struct({
	...IconSearchResult.fields,
	bytes: icon.bytes,
	svg: Schema.String,
	variant: icon.variant,
	viewBox: icon.viewBox,
});

export interface IconSearchResult extends Schema.Schema.Type<typeof IconSearchResult> {}
export interface IconDetail extends Schema.Schema.Type<typeof IconDetail> {}
export const IconSearchPage = Schema.Struct({
	collection: Schema.NullOr(Schema.String),
	count: Schema.Number,
	query: Schema.String,
	results: Schema.Array(IconSearchResult),
	total: Schema.Number,
});
// URLSearchParams.get used the first value when a caller repeated a query key.
const QueryValue = Schema.Union([Schema.String, Schema.Array(Schema.String)]).pipe(
	Schema.decodeTo(Schema.String, {
		decode: SchemaGetter.transform((value) =>
			typeof value === "string" ? value : (value[0] ?? ""),
		),
		encode: SchemaGetter.transform((value) => value),
	}),
);
const sourceFailure = Schema.Struct({
	status: Schema.Literal(500),
	statusText: Schema.Literal(""),
	unhandled: Schema.Literal(true),
	message: Schema.Literal("HTTPError"),
}).pipe(HttpApiSchema.status(500));
export const IconCatalogHttpGroup = HttpApiGroup.make("catalog").add(
	HttpApiEndpoint.get("search", "/api/icons", {
		query: {
			q: Schema.optionalKey(QueryValue),
			collection: Schema.optionalKey(QueryValue),
			limit: Schema.optionalKey(QueryValue),
		},
		success: IconSearchPage,
	}),
	HttpApiEndpoint.get("raw", "/api/icons/:slug.svg", {
		params: { slug: Schema.String },
		success: Schema.String.pipe(HttpApiSchema.asText({ contentType: "image/svg+xml" })),
		error: [Schema.String.pipe(HttpApiSchema.asText(), HttpApiSchema.status(404)), sourceFailure],
	}),
	HttpApiEndpoint.head("rawHead", "/api/icons/:slug.svg", {
		params: { slug: Schema.String },
		success: HttpApiSchema.Empty(200),
		error: [HttpApiSchema.Empty(404), sourceFailure],
	}),
	HttpApiEndpoint.head("detailHead", "/api/icons/:slug", {
		params: { slug: Schema.String },
		error: HttpApiSchema.Empty(405),
	}),
	HttpApiEndpoint.get("detail", "/api/icons/:slug", {
		params: { slug: Schema.String },
		success: IconDetail,
		error: [
			Schema.Struct({ error: Schema.String, slug: Schema.String }).pipe(HttpApiSchema.status(404)),
			sourceFailure,
		],
	}),
);
export const IconCatalogHttpApi = HttpApi.make("IconCatalogHttpApi").add(IconCatalogHttpGroup);
