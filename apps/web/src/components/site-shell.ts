import { Schema } from "effect";
import { Head } from "effect/ui";
import { Html, HtmlHead } from "effect/ui/html";

import { OG_IMAGE, SITE_DESCRIPTION, SITE_NAME, SITE_URL } from "../lib/site-meta";
import { sitePages } from "../site-pages";
import appStyles from "../styles/app.css?url";
import { SiteFooter } from "./site-footer";
import { SiteHeader } from "./site-header";

const FONTS_URL =
	"https://fonts.googleapis.com/css2?family=Hanken+Grotesk:wght@400..700&family=IBM+Plex+Mono:wght@400;500;600&display=swap";

const Named = (name: string, content: string) => HtmlHead.meta({ content, name });
const Property = (property: string, content: string) => HtmlHead.meta({ content, property });

const PageMeta = (path: string) => {
	const page = sitePages[path];
	if (!page) return [Head.title(SITE_NAME), Named("description", SITE_DESCRIPTION)];
	const { description, title } = page;
	const url = `${SITE_URL}${path}`;
	return [
		Head.title(title),
		Named("description", description),
		Property("og:title", title),
		Property("og:description", description),
		Property("og:url", url),
		Named("twitter:title", title),
		Named("twitter:description", description),
		HtmlHead.link({ href: url, rel: "canonical" }),
	];
};

/** The page at a path, or a way home when there is none. */
export const SiteShell = Html.component({
	name: "SiteShell",
	props: Schema.Struct({ icons: Schema.String, path: Schema.String, playground: Schema.String }),
	model: Schema.Struct({}),
	message: Schema.Never,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	head: ({ props }) => [
		HtmlHead.lang("en"),
		Named("viewport", "width=device-width, initial-scale=1"),
		...PageMeta(props.path),
		Named("theme-color", "#f6f1e7"),
		Property("og:type", "website"),
		Property("og:site_name", SITE_NAME),
		Property("og:image", OG_IMAGE.url),
		Property("og:image:type", OG_IMAGE.type),
		Property("og:image:width", OG_IMAGE.width),
		Property("og:image:height", OG_IMAGE.height),
		Property("og:image:alt", OG_IMAGE.alt),
		Named("twitter:card", "summary_large_image"),
		Named("twitter:image", OG_IMAGE.url),
		Named("twitter:image:alt", OG_IMAGE.alt),
		HtmlHead.link({ href: "/icon.svg", rel: "icon", type: "image/svg+xml" }),
		HtmlHead.link({ href: "https://fonts.googleapis.com", rel: "preconnect" }),
		HtmlHead.link({
			crossorigin: "anonymous",
			href: "https://fonts.gstatic.com",
			rel: "preconnect",
		}),
		HtmlHead.link({ href: FONTS_URL, rel: "stylesheet" }),
		HtmlHead.link({ href: appStyles, rel: "stylesheet" }),
	],
	view: (h) => {
		const { path, ...surfaceUrls } = h.props;
		const page = sitePages[path];
		return page
			? h.div
					.class("sketchi-web")
					.children(
						SiteHeader(h, path, surfaceUrls),
						h.main.children(page.View(h, surfaceUrls)),
						SiteFooter(h, path, surfaceUrls),
					)
			: h.main
					.class("sketchi-not-found")
					.children(
						h.h1.children("This page isn’t on the board."),
						h.a
							.class("button button--brand button--xl")
							.attr("href", "/")
							.children("Back to Sketchi"),
					);
	},
});
