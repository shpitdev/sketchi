import { Array as Arr } from "effect";
import { useCallback } from "react";

const LOOKAHEAD = "0px 0px 1200px 0px";

export function useLoadOnScroll<Sentinel extends Element>(
	loaded: number | undefined,
	onNearEnd: () => void,
) {
	return useCallback(
		(element: Sentinel | null) => {
			if (loaded === undefined || !element || typeof IntersectionObserver === "undefined") return;
			const observer = new IntersectionObserver(
				(entries) => {
					if (Arr.some(entries, (entry) => entry.isIntersecting)) onNearEnd();
				},
				{ rootMargin: LOOKAHEAD },
			);
			observer.observe(element);
			return () => observer.disconnect();
		},
		[loaded, onNearEnd],
	);
}
