import type { MarkFeatures } from "@sketchi/icon-catalog";
import { Context, type Effect } from "effect";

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

export interface PreparedIconImage {
	readonly png: string;
	/** Measured on the untrimmed drawing at the catalog's look-alike size. */
	readonly features: MarkFeatures;
}

export interface IconImagingResult {
	readonly exported: Readonly<Record<string, string>>;
	/** An id is missing when its image drew nothing. */
	readonly prepared: Readonly<Record<string, PreparedIconImage>>;
}

/** A Worker cannot do this raster work; Studio runs it in Browser Rendering. */
export class IconImaging extends Context.Service<
	IconImaging,
	{
		readonly run: (job: IconImagingJob) => Effect.Effect<IconImagingResult, IconImagingError>;
	}
>()("@sketchi/icon-draw/IconImaging") {}
