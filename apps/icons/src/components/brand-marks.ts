import {
	WORDMARK_HEIGHT,
	WORDMARK_PATH,
	WORDMARK_WIDTH,
} from "@sketchi/ui/components/sketchi-wordmark-ink";
import type { Html } from "effect/ui/html";

const SHOWN_HEIGHT = 30;

/** Pass a name only when no surrounding link already names the mark. */
export const SketchiWordmark = <M>(h: Html.H<M>, accessibleName?: string) =>
	h.svg
		.class("sketchi-wordmark")
		.attrs({
			"aria-hidden": accessibleName ? undefined : "true",
			"aria-label": accessibleName,
			fill: "currentColor",
			height: String(SHOWN_HEIGHT),
			role: accessibleName ? "img" : undefined,
			viewBox: `0 0 ${WORDMARK_WIDTH} ${WORDMARK_HEIGHT}`,
			width: String(Math.round((SHOWN_HEIGHT * WORDMARK_WIDTH) / WORDMARK_HEIGHT)),
		})
		.children(h.path.attr("d", WORDMARK_PATH));

/** A copy of /brand/github.svg; change both together. */
export const GitHubMark = <M>(h: Html.H<M>) =>
	h.svg
		.attrs({ "aria-hidden": "true", fill: "currentColor", viewBox: "0 0 512 512" })
		.children(
			h.g
				.attr("transform", "translate(30.72 31.6) scale(4.506)")
				.children(
					h.path.attr(
						"d",
						"M50 1C22.39 1 0 23.386 0 51c0 22.092 14.327 40.834 34.193 47.446 2.499.462 3.417-1.085 3.417-2.406 0-1.192-.047-5.131-.068-9.309-13.91 3.025-16.846-5.9-16.846-5.9-2.274-5.779-5.551-7.315-5.551-7.315-4.537-3.104.341-3.04.341-3.04 5.022.353 7.665 5.153 7.665 5.153 4.46 7.644 11.697 5.434 14.55 4.156.449-3.232 1.745-5.437 3.175-6.686-11.106-1.264-22.78-5.552-22.78-24.71 0-5.459 1.953-9.92 5.151-13.42-.519-1.26-2.23-6.346.485-13.233 0 0 4.198-1.344 13.753 5.125 3.988-1.108 8.266-1.663 12.515-1.682 4.25.019 8.53.574 12.526 1.682 9.544-6.469 13.736-5.125 13.736-5.125 2.722 6.887 1.01 11.973.49 13.232 3.206 3.502 5.146 7.962 5.146 13.42 0 19.205-11.697 23.434-22.83 24.671 1.793 1.552 3.391 4.595 3.391 9.26 0 6.69-.058 12.074-.058 13.721 0 1.33.9 2.89 3.435 2.399C85.692 91.819 100 73.085 100 51c0-27.614-22.386-50-50-50",
					),
				),
		);
