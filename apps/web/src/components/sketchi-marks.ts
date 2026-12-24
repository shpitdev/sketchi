import {
	WORDMARK_HEIGHT,
	WORDMARK_PATH,
	WORDMARK_WIDTH,
} from "@sketchi/ui/components/sketchi-wordmark-ink";
import type { Html } from "effect/ui/html";

type H = Html.H<never>;

export const SketchiIcon = (h: H) =>
	h.img.class("sk-icon").attrs({ alt: "", height: "30", src: "/icon.svg", width: "30" });

/** Hidden from screen readers unless `name` says what it is. */
export const SketchiWordmark = (h: H, name?: string) =>
	h.svg
		.class("sketchi-wordmark")
		.attrs({
			height: "30",
			viewBox: `0 0 ${WORDMARK_WIDTH} ${WORDMARK_HEIGHT}`,
			width: "80",
			...(name ? { "aria-label": name, role: "img" } : { "aria-hidden": "true" }),
		})
		.children(h.path.attr("d", WORDMARK_PATH));
