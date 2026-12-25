import type { Html } from "effect/ui/html";

import { SketchiWordmark } from "@sketchi/ui/components/brand-marks";
import { PLAYGROUND_URL, SKETCHI_WEB_HOME_URL } from "../shared/site";

export const SiteFooter = <M>(h: Html.H<M>) =>
	h.footer.class("icons-footer").children(
		h.div.class("icons-shell icons-footer__inner").children(
			h.a
				.class("icons-footer__brand")
				.attr("href", SKETCHI_WEB_HOME_URL)
				.children(
					h.img.attrs({ alt: "", height: "24", src: "/icon.svg", width: "24" }),
					SketchiWordmark(h, "Sketchi"),
				),
			h.nav.attr("aria-label", "Footer").children(
				h.a.attr("href", `${SKETCHI_WEB_HOME_URL}/docs`).children("Docs"),
				h.a.attr("href", PLAYGROUND_URL).children("Playground"),
				// The router's catch-all would open this file as a missing page.
				h.a.attrs({ href: "/llms.txt", rel: "external" }).children("llms.txt"),
			),
		),
	);
