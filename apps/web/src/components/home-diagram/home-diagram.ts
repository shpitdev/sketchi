import type { Html } from "effect/ui/html";

import { HOME_DIAGRAM } from "./home-diagram-data";

/** The drawing as a picture. `home-diagram-button.ts` makes it editable in the browser. */
export const HomeDiagram = (h: Html.H<never>) =>
	h.figure
		.class("home-diagram")
		.attr("data-state", "image")
		.children(
			h.div
				.class("home-diagram__bar")
				.children(
					h.figcaption
						.class("home-diagram__prompt")
						.children(
							h.span.class("sr-only").children("Made from the prompt "),
							`“${HOME_DIAGRAM.prompt}”`,
						),
					h.button
						.class("button button--outline")
						.attr("type", "button")
						.children(
							h.span.class("icon"),
							h.span.class("home-diagram__action").children("Edit"),
							h.span.class("sr-only").children(" diagram"),
						),
				),
			h.div.class("home-diagram__paper").children(
				h.img.class("home-diagram__image").attrs({
					alt: HOME_DIAGRAM.alt,
					fetchpriority: "high",
					height: `${HOME_DIAGRAM.height}`,
					src: HOME_DIAGRAM.image,
					width: `${HOME_DIAGRAM.width}`,
				}),
			),
			h.p.class("home-diagram__error").attr("role", "alert"),
		);
