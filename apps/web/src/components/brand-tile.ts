import type { Html } from "effect/ui/html";

/** A decorative logo on a card: the page names the product beside it, or hides the whole group. */
export const BrandTile = (h: Html.H<never>, src: string, size: number) =>
	h.span
		.class("brand-tile")
		.children(
			h.img.attrs({ alt: "", decoding: "async", height: `${size}`, src, width: `${size}` }),
		);
