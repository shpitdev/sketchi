import { Effect } from "effect";
import { Mount } from "effect/ui";
import type { Html } from "effect/ui/html";

const LOOKAHEAD = "0px 0px 1200px 0px";

const WaitUntilNear = Mount.make("WaitUntilNear", {}, (node: Element) =>
	Effect.callback<void>((resume) => {
		const observer = new IntersectionObserver(
			(entries) => {
				if (!entries.some((entry) => entry.isIntersecting)) return;
				observer.disconnect();
				resume(Effect.void);
			},
			{ rootMargin: LOOKAHEAD },
		);
		observer.observe(node);
		return Effect.sync(() => observer.disconnect());
	}),
);

/** Sends one message as the reader nears the end of a list. A new `shownCount` watches again. */
export const NearEndSentinel = <M>(
	h: Html.H<M>,
	{ onNear, shownCount }: { readonly onNear: M; readonly shownCount: number },
) =>
	h.div
		.key(`near-end-${shownCount}`)
		.class("icons-scroll-sentinel")
		.attr("aria-hidden", "true")
		.onMount(WaitUntilNear().pipe(Mount.map(() => onNear)));
