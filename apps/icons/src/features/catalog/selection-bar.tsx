import { useAtomValue } from "@effect/atom-react";
import { Icon } from "@sketchi/ui/components/icon";

import { detailIcon, selection } from "./catalog-state";
import { SELECTION_LIMIT } from "./selection";
import type { SelectionAction } from "./use-icon-sources";

/**
 * Appears once anything is selected. The count covers the whole selection,
 * and icons the current search or filter hides are called out so they are
 * never exported by surprise.
 */
export function SelectionBar({
	busySelectionAction,
	onAction,
	onClear,
	selectionProgress,
}: {
	busySelectionAction: SelectionAction | undefined;
	onAction: (action: SelectionAction) => void;
	onClear: () => void;
	selectionProgress: { done: number; total: number };
}) {
	const { capacityLeft, count, hidden } = useAtomValue(selection);
	const detailOpen = useAtomValue(detailIcon) !== undefined;
	if (!count) return null;
	const busy = busySelectionAction !== undefined;
	return (
		<section
			aria-hidden={detailOpen ? "true" : undefined}
			aria-label="Selected icons"
			className="selection-bar"
			inert={detailOpen ? true : undefined}
		>
			<p className="selection-bar__count">
				<strong>{count.toLocaleString()} selected</strong>
				{hidden ? <span>{hidden.toLocaleString()} not shown</span> : null}
				{capacityLeft === 0 ? <span>Limit {SELECTION_LIMIT.toLocaleString()}</span> : null}
			</p>
			<div className="selection-bar__actions">
				<button disabled={busy} onClick={() => onAction("copy")} type="button">
					<Icon name="copy" aria-hidden="true" />
					{busySelectionAction === "copy"
						? `Copying ${selectionProgress.done}/${selectionProgress.total}`
						: "Copy SVGs"}
				</button>
				<button
					className="is-primary"
					disabled={busy}
					onClick={() => onAction("zip")}
					type="button"
				>
					<Icon name="download" aria-hidden="true" />
					{busySelectionAction === "zip"
						? `Zipping ${selectionProgress.done}/${selectionProgress.total}`
						: "Download zip"}
				</button>
				<button
					aria-label="Clear selection"
					className="selection-bar__clear"
					disabled={busy}
					onClick={onClear}
					title="Clear selection"
					type="button"
				>
					<Icon name="x" aria-hidden="true" />
				</button>
			</div>
		</section>
	);
}
