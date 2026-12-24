import { Effect, Schema } from "effect";
import { Atom } from "effect/reactivity";

class LinkNotCopied extends Schema.TaggedError<LinkNotCopied, { readonly brand: unique symbol }>()(
	"LinkNotCopied",
	{ cause: Schema.Defect(), message: Schema.String },
) {}

const copyShareLink = Effect.fn("Studio.artifact.copyShareLink")(function* (path: string) {
	const url = new URL(path, location.origin).href;
	yield* Effect.tryPromise({
		try: () => navigator.clipboard.writeText(url),
		catch: (cause) => new LinkNotCopied({ cause, message: `Copy this link: ${url}` }),
	});
	return path;
});

export const shareLink = Atom.fn(copyShareLink);
