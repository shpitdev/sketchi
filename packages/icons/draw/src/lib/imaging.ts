import { Context, type Effect, Schema } from "effect";

import type { IconImagingError } from "./errors";
import type { IconSource } from "./input";
import type { IconScene } from "./scenes";

export interface IconImagePrepare {
	readonly source: IconSource;
	/** One entry per source, so a large raster is sent and decoded once. */
	readonly sizes: Readonly<Record<string, number>>;
	readonly quantize: boolean;
}

export interface IconImageExport {
	readonly id: string;
	readonly scene: IconScene;
	readonly padding: number;
	readonly scale: number;
}

export interface IconImagingJob {
	readonly prepare: readonly IconImagePrepare[];
	readonly exports: readonly IconImageExport[];
}

export const PreparedIconImage = Schema.Struct({
	png: Schema.String,
	/** Measured on the untrimmed drawing at the catalog's look-alike size. */
	features: Schema.Struct({
		aspect: Schema.Number,
		palette: Schema.Array(Schema.Tuple([Schema.String, Schema.Number])),
		grid: Schema.String,
	}),
});
export interface PreparedIconImage extends Schema.Schema.Type<typeof PreparedIconImage> {}

export const IconImagingResult = Schema.Struct({
	exported: Schema.Record(Schema.String, Schema.String),
	/** An id is missing when its image drew nothing. */
	prepared: Schema.Record(Schema.String, PreparedIconImage),
});
export interface IconImagingResult extends Schema.Schema.Type<typeof IconImagingResult> {}

/** A Worker cannot do this raster work; Studio runs it in Browser Rendering. */
export class IconImaging extends Context.Service<
	IconImaging,
	{
		readonly run: (job: IconImagingJob) => Effect.Effect<IconImagingResult, IconImagingError>;
	}
>()("@sketchi/icon-draw/IconImaging") {}
