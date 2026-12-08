import { Schema } from "effect";

export class IconInputError extends Schema.TaggedError<
	IconInputError,
	{ readonly brand: unique symbol }
>()("IconInputError", {
	code: Schema.String,
	message: Schema.String,
	hint: Schema.String,
}) {}

export class IconModelError extends Schema.TaggedError<
	IconModelError,
	{ readonly brand: unique symbol }
>()("IconModelError", {
	cause: Schema.Defect(),
	message: Schema.String,
	model: Schema.String,
	role: Schema.Literals(["author", "judge"]),
	retryable: Schema.Boolean,
	status: Schema.optional(Schema.Number),
}) {}

export class IconImagingError extends Schema.TaggedError<
	IconImagingError,
	{ readonly brand: unique symbol }
>()("IconImagingError", {
	cause: Schema.Defect(),
	message: Schema.String,
	stage: Schema.Literals(["prepare", "export"]),
}) {}

export class IconRecipeError extends Schema.TaggedError<
	IconRecipeError,
	{ readonly brand: unique symbol }
>()("IconRecipeError", {
	issues: Schema.Array(Schema.String),
	message: Schema.String,
}) {}

export class IconTimeoutError extends Schema.TaggedError<
	IconTimeoutError,
	{ readonly brand: unique symbol }
>()("IconTimeoutError", {
	message: Schema.String,
	stage: Schema.Literals(["source", "lineup", "author", "render", "judge"]),
}) {}

export type IconDrawError =
	| IconInputError
	| IconModelError
	| IconImagingError
	| IconRecipeError
	| IconTimeoutError;
