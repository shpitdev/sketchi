import { useAtomSet, useAtomValue } from "@effect/atom-react";
import { formatCollectionLabel, type SketchiIcon } from "@sketchi/icon-catalog";
import { Icon } from "@sketchi/ui/components/icon";
import { memo } from "react";

import { drawnNames } from "../browser/drawn-names";
import { previewMode } from "../browser/preview-mode";
import { DrawnIcon } from "../../components/drawn-icon";
import { IconMark } from "../../components/icon-mark";
import { catalog, detail, isActive, isSelected, view } from "./catalog-state";

export interface IconCardProps {
	readonly copied: boolean;
	readonly copying: boolean;
	readonly icon: SketchiIcon;
	/** Copies the SVG, or the hand-drawn version for Excalidraw in the drawn view. */
	readonly onCopy: (icon: SketchiIcon) => void;
	readonly onToggleSelected: (icon: SketchiIcon) => void;
}

/**
 * One result. The tile copies the SVG; the corner checkbox adds the icon to
 * the selection and is always visible, so gathering several icons never
 * depends on hover. Memoized: a page of results appended while scrolling leaves
 * the cards already on screen alone.
 */
export const IconCard = memo(function IconCard({
	copied,
	copying,
	icon,
	onCopy,
	onToggleSelected,
}: IconCardProps) {
	const active = useAtomValue(isActive(icon.slug));
	const selected = useAtomValue(isSelected(icon.slug));
	const drawing = useAtomValue(catalog).drawings[icon.slug];
	const shown = useAtomValue(view) === "drawn" ? drawing : undefined;
	const named = useAtomValue(drawnNames);
	const preview = useAtomValue(previewMode);
	const openDetail = useAtomSet(detail);
	const drawnName = shown && named ? icon.name : undefined;
	return (
		<article
			className="icon-card"
			data-active={active ? "true" : "false"}
			data-selected={selected ? "true" : "false"}
		>
			<button
				aria-label={shown ? `Copy ${icon.name} for Excalidraw` : `Copy ${icon.name} SVG`}
				aria-describedby={`icon-meta-${icon.slug}`}
				className="icon-card__copy"
				id={`icon-result-${icon.slug}`}
				onClick={() => onCopy(icon)}
				type="button"
			>
				<span className="icon-card__preview" data-preview={preview}>
					{shown ? (
						<DrawnIcon className="icon-card__drawing" name={drawnName} recipe={shown} />
					) : (
						<IconMark icon={icon} lazy />
					)}
					<span className="icon-card__copy-cue">
						{copying ? "Copying" : copied ? "Copied" : shown ? "Copy" : "Copy SVG"}
					</span>
				</span>
				{/* Named, the tile already writes the name. */}
				{drawnName ? null : <span className="icon-card__name">{icon.name}</span>}
				<span className="icon-card__collection" id={`icon-meta-${icon.slug}`}>
					{formatCollectionLabel(icon.collection)}
				</span>
			</button>
			<label className="icon-card__check" title={selected ? "Selected" : "Select"}>
				<input
					aria-label={`Select ${icon.name}`}
					checked={selected}
					onChange={() => onToggleSelected(icon)}
					type="checkbox"
				/>
				<span aria-hidden="true" className="icon-card__box">
					<Icon name="check" />
				</span>
			</label>
			<button
				aria-label={`View ${icon.name} details`}
				className="icon-card__details"
				onClick={() =>
					openDetail({
						opener: document.activeElement instanceof HTMLElement ? document.activeElement : null,
						slug: icon.slug,
					})
				}
				title="Details"
				type="button"
			>
				<Icon name="info" aria-hidden="true" />
			</button>
		</article>
	);
});
