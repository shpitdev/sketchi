import { useAtomValue } from "@effect/atom-react";
import { String as Str } from "effect";
import { Icon } from "@sketchi/ui/components/icon";

import type { CommunityIconEntry } from "./entry";
import { drawnNames } from "../browser/drawn-names";
import { previewMode } from "../browser/preview-mode";
import { DrawnIcon } from "../../components/drawn-icon";

/** One community icon. The tile copies it as Excalidraw shapes; the corner opens its details. */
export function CommunityCard({
	copied,
	icon,
	onCopy,
	onDetails,
}: {
	readonly copied: boolean;
	readonly icon: CommunityIconEntry;
	readonly onCopy: (icon: CommunityIconEntry) => void;
	readonly onDetails: (icon: CommunityIconEntry) => void;
}) {
	const named = useAtomValue(drawnNames);
	const preview = useAtomValue(previewMode);
	const metaId = `community-meta-${Str.replace("/", "-")(icon.slug)}`;
	return (
		<article className="icon-card">
			<button
				aria-describedby={metaId}
				aria-label={`Copy ${icon.name} for Excalidraw`}
				className="icon-card__copy"
				onClick={() => onCopy(icon)}
				type="button"
			>
				<span className="icon-card__preview" data-preview={preview}>
					<DrawnIcon
						className="community-card__drawing"
						name={named ? icon.name : undefined}
						recipe={icon.recipe}
					/>
					<span className="icon-card__copy-cue">{copied ? "Copied" : "Copy"}</span>
				</span>
				{/* Named, the tile already writes the name. */}
				{named ? null : <span className="icon-card__name">{icon.name}</span>}
				<span className="icon-card__collection community-card__slug" id={metaId}>
					{icon.slug}
				</span>
			</button>
			<button
				aria-label={`View ${icon.name} details`}
				className="icon-card__details"
				onClick={() => onDetails(icon)}
				title="Details"
				type="button"
			>
				<Icon name="info" aria-hidden="true" />
			</button>
		</article>
	);
}
