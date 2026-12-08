import { COMMUNITY_ICON_SLUG_PREFIX, type IconRecipe } from "@sketchi/drawing";
import { Schema } from "effect";

import { COMMUNITY_ICON_NAME_MAX_LENGTH } from "./recipe";

export const CommunityIconVerdict = Schema.Struct({
	recognizable: Schema.Boolean,
	score: Schema.optionalKey(Schema.Finite.check(Schema.isBetween({ minimum: 0, maximum: 1 }))),
	reason: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(280))),
	judge: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(64))),
});
export interface CommunityIconVerdict extends Schema.Schema.Type<typeof CommunityIconVerdict> {}

/**
 * The recipe is checked by the shared recipe checker after decoding, so its issues read the
 * same as everywhere else recipes go.
 */
export const PublishCommunityIconRequest = Schema.Struct({
	name: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(200)),
	recipe: Schema.Unknown,
	verdict: Schema.optionalKey(CommunityIconVerdict),
});
export interface PublishCommunityIconRequest extends Schema.Schema.Type<
	typeof PublishCommunityIconRequest
> {}

/** `slug` is bare; diagrams name it with the community prefix. */
export interface CommunityIcon {
	readonly slug: string;
	readonly name: string;
	readonly recipe: IconRecipe;
	readonly colors: readonly string[];
	readonly createdAt: string;
	readonly hash: string;
	readonly verdict?: CommunityIconVerdict;
}

export const COMMUNITY_ICON_LIMITS = Object.freeze({
	maxBodyBytes: 8 * 1024,
	maxNameLength: COMMUNITY_ICON_NAME_MAX_LENGTH,
	defaultPageSize: 60,
	maxPageSize: 100,
	maxPerDiagram: 24,
});

export function communityDiagramSlug(slug: string): string {
	return `${COMMUNITY_ICON_SLUG_PREFIX}${slug}`;
}

export function bareCommunitySlug(slug: string): string {
	return slug.startsWith(COMMUNITY_ICON_SLUG_PREFIX)
		? slug.slice(COMMUNITY_ICON_SLUG_PREFIX.length)
		: slug;
}

export class CommunityIconInvalidRequestError extends Schema.TaggedError<
	CommunityIconInvalidRequestError,
	{ readonly brand: unique symbol }
>()("CommunityIconInvalidRequestError", {
	code: Schema.Literals(["invalid_request", "invalid_recipe", "recipe_clips"]),
	message: Schema.String,
	issues: Schema.Array(Schema.String),
}) {}

export class CommunityIconRejectedError extends Schema.TaggedError<
	CommunityIconRejectedError,
	{ readonly brand: unique symbol }
>()("CommunityIconRejectedError", { message: Schema.String }) {}

export class CommunityIconModerationUnavailableError extends Schema.TaggedError<
	CommunityIconModerationUnavailableError,
	{ readonly brand: unique symbol }
>()("CommunityIconModerationUnavailableError", {
	cause: Schema.Defect(),
	message: Schema.String,
}) {}

export class CommunityIconStorageError extends Schema.TaggedError<
	CommunityIconStorageError,
	{ readonly brand: unique symbol }
>()("CommunityIconStorageError", {
	cause: Schema.Defect(),
	message: Schema.String,
	operation: Schema.Literals(["read", "write"]),
}) {}
