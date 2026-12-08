import { useAtom } from "@effect/atom-react";
import { Icon } from "@sketchi/ui/components/icon";

import { drawnNames } from "../features/browser/drawn-names";

export function NamesToggle() {
	const [value, setValue] = useAtom(drawnNames);
	return (
		<button
			aria-pressed={value}
			className="names-toggle"
			onClick={() => setValue(!value)}
			type="button"
		>
			<Icon name="case-sensitive" aria-hidden="true" />
			<span>Names</span>
		</button>
	);
}
