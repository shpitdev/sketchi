import { copyText } from "@sketchi/ui/lib/browser-actions";

import { connectHomeDiagram } from "./components/home-diagram/home-diagram-button";

for (const button of document.querySelectorAll<HTMLButtonElement>(".command-block button")) {
	const command = button.previousElementSibling?.textContent ?? "";
	const [label, tooltip] = [button.ariaLabel, button.dataset["tooltip"]];
	let resetting: ReturnType<typeof setTimeout> | undefined;
	const show = (isCopied: boolean) => {
		button.ariaLabel = isCopied ? "Copied" : label;
		button.dataset["tooltip"] = isCopied ? "Copied" : tooltip;
		button.toggleAttribute("data-copied", isCopied);
	};
	button.addEventListener("click", () => {
		copyText(command).then(
			() => {
				show(true);
				clearTimeout(resetting);
				// @effect-diagnostics-next-line globalTimers:off -- The browser clears transient clipboard feedback, replacing the previous reset on another copy.
				resetting = setTimeout(show, 1600, false);
			},
			() => undefined,
		);
	});
}

const closeTooltipsUntilLeft = () => {
	for (const control of document.querySelectorAll("[data-tooltip]:is(:hover, :focus-visible)")) {
		const reopen = () => control.removeAttribute("data-tooltip-closed");
		control.setAttribute("data-tooltip-closed", "");
		control.addEventListener("pointerleave", reopen, { once: true });
		control.addEventListener("blur", reopen, { once: true });
	}
};
document.addEventListener("keydown", ({ key }) => {
	if (key === "Escape") closeTooltipsUntilLeft();
});

const homeDiagram = document.querySelector<HTMLElement>(".home-diagram");
if (homeDiagram) connectHomeDiagram(homeDiagram);
