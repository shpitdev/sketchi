import { IconRecipeSchema } from "@sketchi/drawing";
import { Schema } from "effect";

export const ICON_NAME_MAX_LENGTH = 48;
export const ICON_IMAGE_MAX_BYTES = 4 * 1024 * 1024;
/** A request carries one SVG or one base64 raster; this bounds the JSON around it. */
export const ICON_DRAW_REQUEST_MAX_BYTES = Math.ceil((ICON_IMAGE_MAX_BYTES * 4) / 3) + 64 * 1024;

export const IconDrawRequestSchema = Schema.Struct({
	name: Schema.String,
	svg: Schema.optionalKey(Schema.String),
	image: Schema.optionalKey(Schema.String),
	model: Schema.optionalKey(Schema.String),
});

const ModelUsage = Schema.Struct({
	/** Uncached input; cache reads and writes are counted separately. */
	inputTokens: Schema.Number,
	outputTokens: Schema.Number,
	cacheReadTokens: Schema.Number,
	cacheWriteTokens: Schema.Number,
});
const ModelCall = Schema.Struct({
	role: Schema.Literals(["author", "judge"]),
	model: Schema.String,
	usage: ModelUsage,
	ms: Schema.Number,
});
export interface ModelCall extends Schema.Schema.Type<typeof ModelCall> {}

const IconDrawUsage = Schema.Struct({
	calls: Schema.Number,
	/** Every input token, cached or not. */
	inputTokens: Schema.Number,
	cacheReadTokens: Schema.Number,
	cacheWriteTokens: Schema.Number,
	outputTokens: Schema.Number,
	ms: Schema.Number,
	byCall: Schema.Array(ModelCall),
});
interface IconDrawUsage extends Schema.Schema.Type<typeof IconDrawUsage> {}

export const IconJudgeVerdict = Schema.Struct({
	recognizable: Schema.Boolean,
	picked: Schema.optionalKey(Schema.String),
	lineup: Schema.Array(Schema.String),
	model: Schema.String,
	attempts: Schema.Number,
	error: Schema.optionalKey(Schema.String),
});
export interface IconJudgeVerdict extends Schema.Schema.Type<typeof IconJudgeVerdict> {}

export const AuthorTurnOutcome = Schema.Struct({
	outcome: Schema.Literals(["drawn", "accepted", "invalid"]),
	issues: Schema.optionalKey(Schema.Array(Schema.String)),
});
export interface AuthorTurnOutcome extends Schema.Schema.Type<typeof AuthorTurnOutcome> {}

const IconLibrary = Schema.Struct({
	type: Schema.Literal("excalidrawlib"),
	version: Schema.Literal(2),
	source: Schema.String,
	libraryItems: Schema.Array(
		Schema.Struct({
			id: Schema.String,
			status: Schema.Literal("published"),
			created: Schema.Number,
			name: Schema.String,
			// Elements travel as Excalidraw data, not as a second drawing model.
			elements: Schema.Array(Schema.Unknown),
		}),
	),
});
export interface IconLibrary extends Schema.Schema.Type<typeof IconLibrary> {}

export const IconDrawSuccess = Schema.Struct({
	ok: Schema.Literal(true),
	status: Schema.Literal("drawn"),
	name: Schema.String,
	recipe: IconRecipeSchema,
	previews: Schema.Struct({ png28: Schema.String, png112: Schema.String }),
	excalidrawlib: IconLibrary,
	palette: Schema.Array(Schema.Tuple([Schema.String, Schema.Number])),
	judge: IconJudgeVerdict,
	author: Schema.Struct({
		model: Schema.String,
		rounds: Schema.Number,
		accepted: Schema.Boolean,
		turns: Schema.Array(AuthorTurnOutcome),
	}),
	usage: IconDrawUsage,
});
export interface IconDrawSuccess extends Schema.Schema.Type<typeof IconDrawSuccess> {}
