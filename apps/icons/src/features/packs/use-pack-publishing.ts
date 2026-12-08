import { useCallback, useState } from "react";

import type { PackExcalidrawState, PublishResult } from "./publication";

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
