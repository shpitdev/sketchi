export const SITE_URL = "https://sketchi.app";

export const SITE_NAME = "Sketchi";

export const SITE_DESCRIPTION =
	"Describe a diagram and Sketchi draws it in Excalidraw, with product logos, ready to edit. Use it in the browser, a coding agent or the terminal.";

export const OG_IMAGE = {
	url: `${SITE_URL}/media/sketchi-card.png`,
	width: "1200",
	height: "630",
	type: "image/png",
	alt: "The Sketchi wordmark beside a hand-drawn architecture diagram Sketchi made: a Next.js app on Vercel and a GitHub webhook call an API on Cloudflare Workers, which reads Postgres and caches in Redis.",
} as const;
