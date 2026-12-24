import "@tanstack/react-start/server-only";

import {
	BuildIconLoadError,
	makeBuildIconCatalog,
	type BuildIconCatalog,
} from "@sketchi/diagrams/build";
import {
	labelLogos,
	logosNamedInText,
	matchIconMentions,
	type NamedLogo,
} from "@sketchi/icon-catalog";
import { iconManifest, nodeLogoIcons } from "@sketchi/icon-catalog/catalog";
import { CONCEPT_ICONS } from "@sketchi/icon-catalog/concepts";
import nativeIcons from "@sketchi/icon-catalog/native-icons";
import { Effect } from "effect";

export const NODE_LOGO_ASSET_PATH = "/node-logos/";

export function logosNamedIn(text: string): NamedLogo[] {
	return logosNamedInText(text, nodeLogoIcons);
}

export interface LabelLogo {
	readonly collection: string;
	readonly distinctive: boolean;
	readonly slug: string;
}

/** The logos a label names. A build with logos on draws the first by itself. */
export function logosInLabel(label: string): LabelLogo[] {
	const distinctive = new Set(
		matchIconMentions(label, nodeLogoIcons).flatMap((mention) =>
			mention.distinctive ? [mention.icon.slug] : [],
		),
	);
	return labelLogos(label, nodeLogoIcons).named.map(({ collection, slug }) => ({
		collection,
		distinctive: distinctive.has(slug),
		slug,
	}));
}

export function logosWithSlugs(slugs: readonly string[]): NamedLogo[] {
	const wanted = new Set(slugs);
	return nodeLogoIcons
		.filter((icon) => wanted.has(icon.slug))
		.map((icon) => ({
			...(icon.aliases.length > 0 ? { aliases: icon.aliases } : {}),
			collection: icon.collection,
			name: icon.name,
			slug: icon.slug,
		}));
}

export interface StudioAssetsBinding {
	fetch(input: Request | URL | string, init?: RequestInit): Promise<Response>;
}

const catalogs = new WeakMap<StudioAssetsBinding, Map<string, BuildIconCatalog>>();

/**
 * Assets are addressed at the request's own origin: deployed ASSETS ignores the
 * host, and the local Vite dev server rejects hosts it does not serve.
 */
export function studioIconCatalog(assets: StudioAssetsBinding, origin: string): BuildIconCatalog {
	const byOrigin = catalogs.get(assets) ?? new Map<string, BuildIconCatalog>();
	catalogs.set(assets, byOrigin);
	const cached = byOrigin.get(origin);
	if (cached) return cached;
	const catalog = makeBuildIconCatalog({
		icons: iconManifest.icons,
		concepts: CONCEPT_ICONS,
		loadSvg: (icon) =>
			Effect.tryPromise({
				try: async (signal) => {
					const response = await assets.fetch(
						new URL(`${NODE_LOGO_ASSET_PATH}${encodeURIComponent(icon.slug)}.svg`, origin),
						{ signal },
					);
					if (!response.ok) {
						throw new Error(`Node logo asset returned HTTP ${response.status}.`);
					}
					return response.text();
				},
				catch: (cause) =>
					BuildIconLoadError.make({
						cause,
						message: `Node logo ${icon.slug} could not be read from static assets.`,
						slug: icon.slug,
					}),
			}),
		recipes: nativeIcons,
		slugLookup: "sketchi.searchIcons({ q })",
		wordmarks: true,
	});
	byOrigin.set(origin, catalog);
	return catalog;
}
