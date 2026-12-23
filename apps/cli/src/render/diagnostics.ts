import { Schema } from "effect";

const ImageRenderFailureCode = Schema.Literals([
	"invalid_render_artifact",
	"render_limit_exceeded",
	"unsupported_render_glyph",
	"rasterization_failed",
]);

const ImageRenderFailureStage = Schema.Literals(["artifact", "geometry", "font", "rasterization"]);

export class ImageRenderError extends Schema.TaggedError<
	ImageRenderError,
	{ readonly brand: unique symbol }
>()("ImageRenderError", {
	cause: Schema.Defect(),
	code: ImageRenderFailureCode,
	stage: ImageRenderFailureStage,
	message: Schema.String,
	details: Schema.Array(Schema.String),
}) {}
