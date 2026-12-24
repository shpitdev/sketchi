import type { Html } from "effect/ui/html";

import { CLI_NPM_URL, REPO_URL } from "../lib/cli-package";
import type { WebSurfaceUrls } from "../lib/surface-urls";
import { SketchiIcon, SketchiWordmark } from "./sketchi-marks";

type H = Html.H<never>;

export const SiteFooter = (h: H, path: string, { icons, playground }: WebSurfaceUrls) => {
	const Link = (href: string) =>
		h.a.attrs({ "aria-current": href === path ? "page" : undefined, href });
	const Column = (label: string, links: readonly ReturnType<typeof Link>[]) =>
		h.nav
			.class("site-footer__col")
			.attr("aria-label", label)
			.children(h.ul.children(links.map((link) => h.li.children(link))));
	return h.footer.class("site-footer").children(
		h.div.class("sk-shell site-footer__inner").children(
			h.div.class("site-footer__about").children(
				h.span.class("site-footer__brand").children(SketchiIcon(h), SketchiWordmark(h, "Sketchi")),
				h.a
					.class("site-footer__gh")
					.attrs({
						"aria-label": "Sketchi on GitHub",
						href: REPO_URL,
						rel: "noreferrer",
						target: "_blank",
					})
					.children(h.span.class("gh-mark"), "Open source on GitHub"),
			),
			Column("Product", [
				Link(playground).children("Playground"),
				Link(icons).children("Icons"),
				Link("/#cli").children("CLI"),
				Link("/agents").children("Agents"),
				Link("/docs").children("Docs"),
			]),
			Column("Agents", [
				Link("/agents/claude-code").children("Claude Code"),
				Link("/agents/codex").children("Codex"),
				Link("/agents/opencode").children("OpenCode"),
				Link("/agents/antigravity").children("Antigravity"),
			]),
			Column("More", [
				Link(CLI_NPM_URL)
					.class("site-footer__npm")
					.attr("aria-label", "sketchi on npm")
					.children(h.span.class("npm-mark npm-mark--sm")),
				Link("/llms.txt").children("llms.txt"),
			]),
		),
		h.div
			.class("site-footer__base")
			.children(h.div.class("sk-shell site-footer__base-inner").children("© Sketchi")),
	);
};
