import type { Html } from "effect/ui/html";

import { BrandTile } from "./brand-tile";

type H = Html.H<never>;

const rowOne = [
	"react",
	"typescript",
	"nextjs",
	"tailwindcss",
	"nodejs",
	"python",
	"go",
	"rust",
	"graphql",
	"prisma",
	"figma",
	"linear",
	"notion",
	"slack",
];

const rowTwo = [
	"cloudflare",
	"aws",
	"googlecloud",
	"vercel",
	"docker",
	"kubernetes",
	"postgresql",
	"redis",
	"mongodb",
	"supabase",
	"github",
	"openai",
	"anthropic",
];

const iconPacks = [
	{ id: "palantir", name: "Palantir" },
	{ id: "aws", name: "AWS" },
	{ id: "google-cloud", name: "Google Cloud" },
	{ id: "databricks", name: "Databricks" },
	{ id: "snowflake", name: "Snowflake" },
	{ id: "saas-payments", name: "SaaS & payments" },
];

/** The row twice over, so it can slide by its own length and start again unseen. */
const Rail = (h: H, slugs: readonly string[]) => {
	const cycle = h.div
		.class("icon-rail__cycle")
		.children(slugs.map((slug) => BrandTile(h, `/brand/${slug}.svg`, 30)));
	return h.div.class("icon-rail").children(cycle, cycle);
};

export const IconWall = (h: H, icons: string) =>
	h.section
		.class("sk-section icon-wall")
		.id("icons")
		.children(
			h.div.class("sk-shell").children(
				h.div.class("icon-wall__head").children(
					h.div.class("icon-wall__copy").children(
						h.h2
							.class("sk-section__title icon-wall__title")
							.children("Product logos and icon packs"),
						h.p
							.class("icon-wall__lead")
							.children(
								"Diagrams take their logos from Sketchi Icons, where you can also add hand-drawn packs to your own Excalidraw library.",
							),
						h.ul
							.class("icon-wall__packs")
							.attr("aria-label", "Icon packs")
							.children(
								iconPacks.map(({ id, name }) =>
									h.li.children(
										h.a
											.class("icon-wall__pack")
											.attr("href", `${icons}/packs/${id}`)
											.children(name),
									),
								),
							),
					),
					h.a
						.class("button button--outline button--xl")
						.attr("href", icons)
						.children("Browse icons"),
				),
				h.div
					.class("icon-wall__rails")
					.attr("aria-hidden", "true")
					.children(Rail(h, rowOne), Rail(h, rowTwo)),
			),
		);
