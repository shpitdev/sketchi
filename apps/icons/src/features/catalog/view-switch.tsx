import { useAtomSet, useAtomValue } from "@effect/atom-react";
import { Array as Arr } from "effect";

import { criteria, view as viewAtom } from "./catalog-state";

const views = [
	{ label: "SVG", view: "svg" },
	{ label: "Hand-drawn", view: "drawn" },
] as const;

/** Two pressed-state buttons that switch the grid between SVGs and hand-drawn marks. */
export function ViewSwitch() {
	const value = useAtomValue(viewAtom);
	const setCriteria = useAtomSet(criteria);
	return (
		<div aria-label="Icon style" className="view-switch" role="group">
			{Arr.map(views, ({ label, view }) => (
				<button
					aria-pressed={value === view}
					key={view}
					onClick={() => setCriteria((current) => ({ ...current, view }))}
					type="button"
				>
					{label}
				</button>
			))}
		</div>
	);
}
