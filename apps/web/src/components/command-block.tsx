import { CopyButton } from "./copy-button";

export interface CommandBlockProps {
	/** Shell commands must run as pasted. */
	value: string;
	label: string;
	kind?: "code" | "prose";
}

export function CommandBlock({ value, label, kind = "code" }: CommandBlockProps) {
	return (
		<div className="command-block" data-kind={kind}>
			{/* oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- a scrolling region must be reachable from the keyboard. */}
			<pre aria-label={label} className="command-block__code" tabIndex={0}>
				<code>{value}</code>
			</pre>
			<CopyButton label={label} value={value} />
		</div>
	);
}
