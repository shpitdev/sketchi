import type { SketchiIcon } from "@sketchi/icon-catalog";
import type { Html } from "effect/ui/html";

import type { PreviewMode } from "../features/browser/drawing-display";

export const IconMark = <M>(
	h: Html.H<M>,
	{
		alt = "",
		icon,
		isLazy = false,
		preview,
	}: {
		readonly alt?: string;
		readonly icon: Pick<SketchiIcon, "onDark" | "onLight" | "svgPath">;
		readonly isLazy?: boolean;
		readonly preview: PreviewMode;
	},
) =>
	h.span
		.class("icon-mark")
		.attrs({
			"data-surface": preview,
			"data-treatment": preview === "dark" ? icon.onDark : icon.onLight,
		})
		.children(h.img.attrs({ alt, loading: isLazy ? "lazy" : undefined, src: icon.svgPath }));
