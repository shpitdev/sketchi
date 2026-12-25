import { copyText } from "@sketchi/ui/lib/browser-actions";

export const codeActions = { copy: "Copy code" };

let clearCopied = () => {};

function showCopied(button: HTMLButtonElement): void {
	clearCopied();
	const label = button.ariaLabel;
	button.ariaLabel = "Copied";
	button.toggleAttribute("data-copied", true);
	// @effect-diagnostics-next-line globalTimers:off -- The browser clears transient clipboard feedback, replacing the previous reset on another copy.
	const resetting = setTimeout(() => clearCopied(), 2000);
	clearCopied = () => {
		clearTimeout(resetting);
		button.ariaLabel = label;
		button.toggleAttribute("data-copied", false);
	};
}

function act({ target }: MouseEvent): void {
	const button =
		target instanceof Element ? target.closest<HTMLButtonElement>("[data-action]") : null;
	const block = button?.parentElement;
	if (!block) return;
	copyText(block.querySelector("code")?.textContent ?? "").then(
		() => showCopied(button),
		() => undefined,
	);
}

export function connectMarkdownActions(reply: HTMLElement): () => void {
	reply.addEventListener("click", act);
	return () => reply.removeEventListener("click", act);
}
