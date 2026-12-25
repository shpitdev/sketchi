import { isFamilyInvalidStatus } from "@sketchi/diagrams/build/family-build-contracts";
import type { Html } from "effect/ui/html";

import type { FailedDrawing } from "./build-result";

export const DrawingProgress = <M>(
	h: Html.H<M>,
	{
		incomingParts,
		isChange,
		noun,
	}: {
		readonly incomingParts: readonly string[];
		readonly isChange: boolean;
		readonly noun: string;
	},
) => {
	const latest = incomingParts.at(-1);
	return h.p
		.class("studio__progress")
		.children(
			h.span
				.class("studio__progress-verb")
				.children(isChange ? `Changing your ${noun}` : `Drawing your ${noun}`),
			latest !== undefined && h.span.class("studio__progress-part").children(latest),
		);
};

export const FailedDrawingNote = <M>(h: Html.H<M>, failure: FailedDrawing) => {
	const { hint, message } = failureCopy(failure);
	return h.div.class("studio__failure").children(h.p(message), h.small(hint));
};

function failureCopy(status: FailedDrawing): { hint: string; message: string } {
	if (isFamilyInvalidStatus(status)) {
		return {
			message: "This draft needs a clearer structure before it can be drawn.",
			hint: "Clarify the steps or simplify the connections, then try again.",
		};
	}
	switch (status) {
		case "stopped":
			return {
				message: "Stopped before the drawing was finished.",
				hint: "Ask again whenever you're ready.",
			};
		case "invalid_input":
			return {
				message: "I couldn’t understand part of that diagram request.",
				hint: "Describe the main steps and how they connect, then try again.",
			};
		case "quality_failed":
			return {
				message: "This draft needs another pass before it is ready.",
				hint: "Ask Sketchi to simplify the flow or try a shorter description.",
			};
		case "limit_exceeded":
			return {
				message: "This diagram is too large to draw on one canvas.",
				hint: "Split it into smaller diagrams.",
			};
		case "render_failed":
			return {
				message: "The diagram could not be drawn this time.",
				hint: "Try again, or ask for a simpler version.",
			};
		case "export_failed":
			return {
				message: "The diagram was drawn, but its downloads are not ready.",
				hint: "Try generating the diagram again.",
			};
		case "storage_failed":
			return {
				message: "The diagram could not be saved this time.",
				hint: "Try again in a moment.",
			};
	}
}
