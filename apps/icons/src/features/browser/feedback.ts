import { useAtomSet, useAtomValue } from "@effect/atom-react";
import { copyText } from "@sketchi/ui/lib/browser-actions";
import { Effect, Stream } from "effect";
import { AsyncResult, Atom } from "effect/reactivity";
import { useState } from "react";

/** What a copy announces: the notice for each outcome, and the tile that shows "Copied". */
export interface CopyFeedback {
	readonly slug: string;
	readonly done: string;
	readonly failed: string;
}

/**
 * A new notice cancels the preceding expiry; unmount cancels the active sleep.
 * `copy` starts a copy from a click; `copyWithFeedback` is the same copy for an
 * action that already runs as an Effect. A Promise value is handed to the
 * clipboard as is, so it can resolve after the click that started it.
 */
export function useExportFeedback() {
	const [notice] = useState(() =>
		Atom.fn(
			(message: string) =>
				Stream.concat(
					Stream.make(message),
					Stream.fromEffect(Effect.as(Effect.sleep("3200 millis"), "")),
				),
			{ initialValue: "" },
		).pipe(Atom.setIdleTTL(0)),
	);
	const [copied] = useState(() =>
		Atom.fn((slug: string) =>
			Stream.concat(
				Stream.make(slug as string | undefined),
				Stream.fromEffect(Effect.as(Effect.sleep("1800 millis"), undefined)),
			),
		).pipe(Atom.setIdleTTL(0)),
	);
	const showNotice = useAtomSet(notice);
	const showCopied = useAtomSet(copied);
	const copyWithFeedback = <E, R>(
		value: string | Promise<string> | Effect.Effect<string, E, R>,
		{ slug, done, failed }: CopyFeedback,
	): Effect.Effect<void, never, R> =>
		(Effect.isEffect(value)
			? Effect.flatMap(value, (text) => Effect.tryPromise(() => copyText(text)))
			: Effect.tryPromise(() => copyText(value))
		).pipe(
			Effect.match({
				onFailure: () => showNotice(failed),
				onSuccess: () => {
					showCopied(slug);
					showNotice(done);
				},
			}),
		);
	const [copyAction] = useState(() =>
		Atom.fn(
			Effect.fn("Icons.copy")(function* ({
				value,
				feedback,
			}: {
				readonly value: string | Promise<string>;
				readonly feedback: CopyFeedback;
			}) {
				yield* copyWithFeedback<never, never>(value, feedback);
			}),
		).pipe(Atom.setIdleTTL(0)),
	);
	const startCopy = useAtomSet(copyAction);
	return {
		notice: AsyncResult.getOrElse(useAtomValue(notice), () => ""),
		copiedSlug: AsyncResult.getOrElse(useAtomValue(copied), () => undefined),
		showNotice,
		copy: (value: string | Promise<string>, feedback: CopyFeedback) =>
			startCopy({ value, feedback }),
		copyWithFeedback,
	};
}
