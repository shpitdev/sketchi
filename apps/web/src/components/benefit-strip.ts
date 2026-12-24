import type { View } from "effect/ui";
import type { Html } from "effect/ui/html";

import { AgentLogos } from "./agent-logos";

type H = Html.H<never>;

/** Two boxes joined by an arrow, one of them selected in an editor. */
const EditableShapes = (h: H) => {
	const Box = (x: number, y: number, width: number, height: number) =>
		h.rect.attrs({ height: `${height}`, width: `${width}`, x: `${x}`, y: `${y}` });
	return h.svg
		.class("benefit__shapes")
		.attrs({ "aria-hidden": "true", fill: "none", height: "40", viewBox: "0 0 72 40", width: "72" })
		.children(
			Box(2, 11, 20, 18).class("benefit__shape").attr("rx", "4"),
			h.path
				.class("benefit__arrow")
				.attr("d", "M23.5 20 C 31 18.6, 37 18.6, 44 20 M40.6 16.9 L44.4 20 L40.4 23"),
			Box(48, 11, 20, 18).class("benefit__shape benefit__shape--selected").attr("rx", "4"),
			Box(44, 7, 28, 26).class("benefit__selection"),
			[44, 72].flatMap((x) => [7, 33].map((y) => Box(x - 2, y - 2, 4, 4).class("benefit__handle"))),
		);
};

const Benefit = (h: H, title: string, visual: View.Content<never>) =>
	h.li
		.class("benefit")
		.children(
			h.span.class("benefit__visual").children(visual),
			h.strong.class("benefit__title").children(title),
		);

// Each line is checked against the product. "$0" covers Sketchi only: an agent's own model usage
// is billed by its provider, so the copy claims no more.
export const BenefitStrip = (h: H) =>
	h.section
		.class("benefit-strip")
		.attr("aria-label", "Why Sketchi")
		.children(
			h.ul
				.class("sk-shell benefit-strip__list")
				.children(
					Benefit(h, "Native .excalidraw files", EditableShapes(h)),
					Benefit(h, "Works in your agent or CLI", AgentLogos(h)),
					Benefit(h, "No account or API key", h.span.class("benefit__price").children("$0")),
				),
		);
