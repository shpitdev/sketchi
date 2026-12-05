import { useCallback, useState } from "react";

import type { PackExcalidrawState, PublishResult } from "./publication";

/**
 * The packs' Excalidraw states as the server rendered them, updated when a
 * visitor publishes one here: it gets its install link and its open pull
 * request, and is not offered again.
 */
export function usePackPublishing(initial: Readonly<Record<string, PackExcalidrawState>> = {}) {
	const [states, setStates] = useState(initial);
	const [publishing, setPublishing] = useState<string | undefined>(undefined);
	const published = useCallback(
		(id: string, result: PublishResult) => {
			setStates((current) => {
				const installUrl = result.installUrl ?? current[id]?.installUrl;
				const state: PackExcalidrawState = {
					...(installUrl ? { installUrl } : {}),
					pullRequest: { url: result.pullRequestUrl, state: "open" },
					publishable: false,
				};
				return { ...current, [id]: state };
			});
		},
		[setStates],
	);
	return {
		states,
		publishing,
		open: (id: string) => setPublishing(id),
		close: useCallback(() => setPublishing(undefined), [setPublishing]),
		published,
	};
}
