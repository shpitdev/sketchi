/** Browser only: call it for content that opens on demand, never in the first render. */
const modifierKey = () => (/mac/i.test(navigator.platform) ? "⌘" : "Ctrl");

export const shortcutLabel = (key: string) => {
	const modifier = modifierKey();
	return modifier === "⌘" ? `⌘${key}` : `Ctrl ${key}`;
};
