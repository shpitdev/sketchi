import { useAtom } from "@effect/atom-react";
import { Array } from "effect";
import { Icon } from "@sketchi/ui/components/icon";

import { previewMode } from "../features/browser/preview-mode";

const modes = [
	{ icon: "sun", label: "Light preview", mode: "light" },
	{ icon: "moon", label: "Dark preview", mode: "dark" },
] as const;

/** Two pressed-state buttons that switch the background behind every icon. */
export function PreviewToggle() {
	const [value, setValue] = useAtom(previewMode);
	return (
		<div aria-label="Preview background" className="preview-toggle" role="group">
			{Array.map(modes, ({ icon, label, mode }) => (
				<button
					aria-label={label}
					aria-pressed={value === mode}
					key={mode}
					onClick={() => setValue(mode)}
					title={label}
					type="button"
				>
					<Icon aria-hidden="true" name={icon} />
				</button>
			))}
		</div>
	);
}
