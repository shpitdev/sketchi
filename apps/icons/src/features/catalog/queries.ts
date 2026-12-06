import { Effect, Result, Schema } from "effect";
import { Atom } from "effect/reactivity";
import { decodeIconManifest, type IconManifest } from "@sketchi/icon-catalog";

import { loadPublished, queryRuntime, retryOnce } from "../browser/query";
import { DRAWINGS_PATH, PublishedDrawings } from "./drawings";

// The catalog package owns the manifest contract, which the CLI shares.
const PublishedManifest = Schema.declare((payload): payload is IconManifest =>
	Result.isSuccess(Result.try(() => decodeIconManifest(payload))),
);

// The manifest loads once per visit, so returning to the catalog paints at once; a failed
// manifest offers its own retry. Drawings reload on each mount, so a failed load retries.
export const manifestQuery = queryRuntime
	.atom(loadPublished("/icons-manifest.json", "Icon library", PublishedManifest))
	.pipe(Atom.keepAlive, Atom.withServerValueInitial);
export const drawingsQuery = queryRuntime
	.atom((get) =>
		get
			.result(manifestQuery)
			.pipe(
				Effect.andThen(
					loadPublished(DRAWINGS_PATH, "Drawings", PublishedDrawings).pipe(Effect.retry(retryOnce)),
				),
			),
	)
	.pipe(Atom.setIdleTTL(0), Atom.withServerValueInitial);
