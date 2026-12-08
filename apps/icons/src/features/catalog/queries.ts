import { Effect } from "effect";
import { Atom } from "effect/reactivity";
import { IconManifest } from "@sketchi/icon-catalog";

import { loadPublished, queryRuntime, retryOnce } from "../browser/query";
import { DRAWINGS_PATH, PublishedDrawings } from "./drawings";

export const manifestQuery = queryRuntime
	.atom(loadPublished("/icons-manifest.json", "Icon library", IconManifest))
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
