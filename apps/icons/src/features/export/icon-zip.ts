import { downloadBlob } from "@sketchi/ui/lib/browser-actions";
import { Effect, Stream } from "effect";
import { Zip } from "effect/encoding";

import { IconQueryError } from "../browser/query";

export const downloadIconZip = Effect.fn("Icons.catalog.downloadZip")(function* (
	icons: readonly { readonly slug: string; readonly svg: string }[],
) {
	const bytes = yield* Stream.fromIterable(icons).pipe(
		Stream.map(({ slug, svg }) => Zip.file(`${slug}.svg`, svg)),
		Stream.pipeThroughChannel(Zip.encode()),
		Stream.mkUint8Array,
		Effect.catchDefect((cause) =>
			Effect.fail(new IconQueryError({ message: "Could not compress the selected SVGs.", cause })),
		),
	);
	yield* Effect.try(() =>
		downloadBlob(new Blob([bytes], { type: "application/zip" }), "sketchi-icons.zip"),
	);
});
