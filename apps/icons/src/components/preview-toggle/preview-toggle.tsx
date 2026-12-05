import { Array } from "effect";
import { Icon } from "@sketchi/ui/components/icon";

export type PreviewMode = "dark" | "light";

const modes = [
	{ icon: "sun", label: "Light preview", mode: "light" },
	{ icon: "moon", label: "Dark preview", mode: "dark" },
] as const;

/** Two pressed-state buttons that switch the background behind every icon. */
export function PreviewToggle({
	onChange,
	value,
}: {
	onChange: (mode: PreviewMode) => void;
	value: PreviewMode;
}) {
	return (
		<div aria-label="Preview background" className="preview-toggle" role="group">
			{Array.map(modes, ({ icon, label, mode }) => (
				<button
					aria-label={label}
					aria-pressed={value === mode}
					key={mode}
					onClick={() => onChange(mode)}
					title={label}
					type="button"
				>
					<Icon aria-hidden="true" name={icon} />
				</button>
			))}
		</div>
	);
}
