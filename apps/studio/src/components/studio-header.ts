import { GitHubMark, SketchiWordmark } from "@sketchi/ui/components/brand-marks";
import type { View } from "effect/ui";
import type { Html } from "effect/ui/html";

import { SvgIcon } from "./svg-icon";

/**
 * The public product host, never the Worker hostname that happens to serve it:
 * a platform move must not break links we have already shipped.
 */
const SKETCHI_WEB_HOME_URL = "https://sketchi.app";

const SKETCHI_REPO_URL = "https://github.com/shpitdev/sketchi";

/** `route` holds the links and actions of the page below it. */
export const StudioHeader = <M, const C extends View.Children<M>>(
	h: Html.H<M>,
	{ isRuled, route }: { readonly isRuled: boolean; readonly route: C },
) =>
	h.header.class("studio-header", isRuled && "studio-header--ruled").children(
		h.a
			.class("studio-brand")
			.attrs({ "aria-label": "Sketchi home", href: SKETCHI_WEB_HOME_URL })
			.children(
				h.span
					.class("studio-brand__tile")
					.attr("aria-hidden", "true")
					.children(h.img.attrs({ alt: "", height: "30", src: "/icon.svg", width: "30" })),
				SketchiWordmark(h),
			),
		h.div.class("studio-header__route").children(route),
		h.span.class("studio-header__site").children(
			h.a
				.class("studio-header__icon-link")
				.attrs({
					"aria-label": "Docs",
					"data-tooltip": "Docs",
					href: `${SKETCHI_WEB_HOME_URL}/docs`,
				})
				.children(SvgIcon(h, "book-open", 20)),
			h.a
				.class("studio-header__icon-link")
				.attrs({
					"aria-label": "Sketchi on GitHub",
					"data-tooltip": "GitHub",
					href: SKETCHI_REPO_URL,
					rel: "noreferrer",
					target: "_blank",
				})
				.children(GitHubMark(h)),
		),
	);

export const HeaderLink = <M>(h: Html.H<M>, href: string, label: string) =>
	h.a.class("studio-header__link").attr("href", href).children(label);
