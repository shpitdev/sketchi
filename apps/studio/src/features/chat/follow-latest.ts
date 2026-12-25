import { Effect, Queue, Schema, Stream } from "effect";
import { Mount } from "effect/ui";

const NEAR_END = 70;

export const PlaceInLog = Schema.Struct({
	/** Whether the log stays at its end as it grows. */
	isFollowing: Schema.Boolean,
	isNearEnd: Schema.Boolean,
});

/** Keeps a scroller at the end of what it holds, until the reader scrolls up from there. */
export const FollowLatest = Mount.makeStream(
	"FollowLatest",
	{ args: { isFollowing: Schema.Boolean } },
	(scroller: HTMLElement, first, changes) =>
		Stream.callback<typeof PlaceInLog.Type>(
			Effect.fnUntraced(function* (queue) {
				let { isFollowing } = first;
				let isNearEnd = true;
				let lastTop = scroller.scrollTop;
				const stayAtEnd = () => {
					if (isFollowing) scroller.scrollTop = scroller.scrollHeight;
				};
				const onScroll = () => {
					const { clientHeight, scrollHeight, scrollTop } = scroller;
					const below = scrollHeight - clientHeight - scrollTop;
					const place = {
						// Content that shrinks also moves the log up, but leaves it at the end.
						isFollowing: scrollTop < lastTop && below > 1 ? false : isFollowing || below < NEAR_END,
						isNearEnd: below < NEAR_END,
					};
					lastTop = scrollTop;
					if (place.isFollowing === isFollowing && place.isNearEnd === isNearEnd) return;
					({ isFollowing, isNearEnd } = place);
					Queue.offerUnsafe(queue, place);
				};
				yield* Effect.acquireRelease(
					Effect.sync(() => {
						const sizes = new ResizeObserver(stayAtEnd);
						sizes.observe(scroller);
						for (const content of scroller.children) sizes.observe(content);
						scroller.addEventListener("scroll", onScroll, { passive: true });
						return sizes;
					}),
					(sizes) =>
						Effect.sync(() => {
							sizes.disconnect();
							scroller.removeEventListener("scroll", onScroll);
						}),
				);
				yield* Stream.runForEach(changes, (next) =>
					Effect.sync(() => {
						({ isFollowing } = next);
						stayAtEnd();
					}),
				).pipe(Effect.forkScoped);
			}),
		),
);
