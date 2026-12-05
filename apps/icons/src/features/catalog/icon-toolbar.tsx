import { useAtom, useAtomValue } from "@effect/atom-react";
import { Icon } from "@sketchi/ui/components/icon";
import type { RefObject } from "react";

import { PreviewToggle } from "../../components/preview-toggle";
import { activeIcon as activeIconAtom, criteria } from "./catalog-state";
import { CollectionFilter } from "./collection-filter";

/** The page heading, search field, collection filter, and preview background. */
export function IconToolbar({ searchRef }: { searchRef: RefObject<HTMLInputElement | null> }) {
	const [{ query }, setCriteria] = useAtom(criteria);
	const activeIcon = useAtomValue(activeIconAtom);
	const changeQuery = (query: string) => setCriteria((current) => ({ ...current, query }));
	return (
		<div className="icons-toolbar">
			<h2 className="icons-title">Icons</h2>
			<div className="icons-search">
				<Icon name="search" aria-hidden="true" className="icons-search__icon" />
				<input
					aria-activedescendant={activeIcon ? `icon-result-${activeIcon.slug}` : undefined}
					aria-controls="icon-results"
					aria-label="Search icons"
					autoComplete="off"
					enterKeyHint="search"
					onChange={(event) => changeQuery(event.currentTarget.value)}
					placeholder="Search icons"
					ref={searchRef}
					spellCheck={false}
					type="search"
					value={query}
				/>
				{query ? (
					<button
						aria-label="Clear search"
						className="icons-search__clear"
						onClick={() => {
							changeQuery("");
							searchRef.current?.focus();
						}}
						title="Clear search"
						type="button"
					>
						<Icon name="x" aria-hidden="true" />
					</button>
				) : (
					<kbd aria-hidden="true" className="icons-search__key">
						/
					</kbd>
				)}
			</div>
			<CollectionFilter />
			<PreviewToggle />
		</div>
	);
}
