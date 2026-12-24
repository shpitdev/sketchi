import type { Html } from "effect/ui/html";

import { SvgIcon } from "../../components/svg-icon";
import { AddToExcalidrawLink, PullRequestLink } from "./excalidraw-links";
import { packLibraryFileName, packLibraryPath, type PackSummary } from "./packs";
import type { PackExcalidrawState } from "./publication";
import { PublishPackButton } from "./publish-pack-button";

export const PackActions = <M>(
	h: Html.H<M>,
	{
		describedBy,
		excalidraw,
		isNamed,
		pack,
		size,
	}: {
		readonly describedBy: string;
		readonly excalidraw: PackExcalidrawState | undefined;
		readonly isNamed: boolean;
		readonly pack: Pick<PackSummary, "count" | "id">;
		readonly size: "compact" | "large";
	},
) => {
	const isCompact = size === "compact";
	const named = { named: isNamed };
	return h.div
		.class("pack-actions")
		.attr("data-size", size)
		.children(
			h.a
				.class("pack-actions__primary")
				.attrs({
					"aria-describedby": describedBy,
					download: packLibraryFileName(pack.id, named),
					href: packLibraryPath(pack.id, named),
				})
				.children(SvgIcon(h, "download"), h.span(isNamed ? "Download with names" : "Download")),
			excalidraw?.installUrl &&
				AddToExcalidrawLink(h, { describedBy, href: excalidraw.installUrl, isCompact }),
			excalidraw?.pullRequest &&
				PullRequestLink(h, { describedBy, isCompact, pullRequest: excalidraw.pullRequest }),
			excalidraw?.publishable &&
				PublishPackButton(h, {
					key: pack.id,
					props: { describedBy, iconCount: pack.count, packId: pack.id },
				}),
		);
};
