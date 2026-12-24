import type { Html } from "effect/ui/html";

import { CLI_NPM_URL, REPO_URL } from "../lib/cli-package";
import type { WebSurfaceUrls } from "../lib/surface-urls";
import { SketchiIcon, SketchiWordmark } from "./sketchi-marks";

type H = Html.H<never>;

const NEW_TAB = { rel: "noreferrer", target: "_blank" };

const IconLink = (h: H, href: string, label: string, tooltip: string) =>
	h.a.class("icon-link").attrs({ "aria-label": label, "data-tooltip": tooltip, href });

const MenuLink = (h: H, href: string) =>
	h.a.class("button button--outline button--xl").attr("href", href);

export const SiteHeader = (h: H, path: string, { icons, playground }: WebSurfaceUrls) => {
	const PlaygroundLink = (size: "lg" | "xl") =>
		h.a
			.class(`button button--brand button--${size}`)
			.attr("href", playground)
			.children("Playground");
	return h.header.class("site-header").children(
		h.div.class("sk-shell site-header__bar").children(
			h.a
				.class("site-header__brand")
				.attrs({ "aria-label": "Sketchi home", href: "/" })
				.children(SketchiIcon(h), SketchiWordmark(h)),
			h.div.class("site-header__actions").children(
				IconLink(h, icons, "Icons", "Icons").children(h.span.class("icon icon--shapes")),
				IconLink(h, "/docs", "Docs", "Docs")
					.attr("aria-current", path === "/docs" ? "page" : undefined)
					.children(h.span.class("icon icon--book-open")),
				IconLink(h, REPO_URL, "Sketchi on GitHub", "GitHub")
					.attrs(NEW_TAB)
					.children(h.span.class("gh-mark")),
				IconLink(h, CLI_NPM_URL, "sketchi on npm", "npm")
					.attrs(NEW_TAB)
					.children(h.span.class("npm-mark")),
				PlaygroundLink("lg"),
			),
		),
		h.details.class("sk-shell site-header__menu").children(
			h.summary
				.class("button button--outline")
				.attr("aria-label", "Toggle menu")
				.children(h.span.class("icon")),
			h.nav
				.class("site-header__sheet")
				.attr("aria-label", "Menu")
				.children(
					MenuLink(h, "/docs").children(h.span.class("icon icon--book-open"), "Docs"),
					MenuLink(h, icons).children(h.span.class("icon icon--shapes"), "Icons"),
					MenuLink(h, REPO_URL).attrs(NEW_TAB).children(h.span.class("gh-mark"), "GitHub"),
					MenuLink(h, CLI_NPM_URL)
						.attrs({ "aria-label": "sketchi on npm", ...NEW_TAB })
						.children(h.span.class("npm-mark")),
					PlaygroundLink("xl"),
				),
		),
	);
};
