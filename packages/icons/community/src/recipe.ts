import {
	DIAGRAM_ICON_SLUG_MAX_LENGTH,
	COMMUNITY_ICON_SLUG_PREFIX,
	ICON_RECIPE_INK,
	ICON_RECIPE_PAPER,
	type IconRecipe,
	type IconRecipePart,
} from "@sketchi/drawing";
import { Digest } from "effect/crypto";

/** The longest name a community icon keeps; also bounds its slug. */
export const COMMUNITY_ICON_NAME_MAX_LENGTH = 48;

export function cleanCommunityIconName(value: string): string {
	return value
		.normalize("NFC")
		.replace(/\p{Cc}/gu, " ")
		.replace(/\s+/gu, " ")
		.trim();
}

export function communityIconBaseSlug(name: string): string {
	const slug = name
		.normalize("NFKD")
		.replace(/\p{M}/gu, "")
		.toLowerCase()
		.replace(/[^a-z0-9]+/gu, "-")
		.replace(/^-+|-+$/gu, "")
		.slice(0, COMMUNITY_ICON_NAME_MAX_LENGTH)
		.replace(/-+$/u, "");
	return slug || "icon";
}

const MAX_SLUG_LENGTH = DIAGRAM_ICON_SLUG_MAX_LENGTH - COMMUNITY_ICON_SLUG_PREFIX.length;

export function communityIconSlugCandidates(name: string, hash: string): string[] {
	const base = communityIconBaseSlug(name);
	const suffixed = [6, 12, 24].map((length) => {
		const suffix = hash.slice(0, length);
		const head = base.slice(0, MAX_SLUG_LENGTH - suffix.length - 1).replace(/-+$/u, "");
		return head ? `${head}-${suffix}` : suffix;
	});
	return [base, ...suffixed];
}

export function communityIconColors(recipe: IconRecipe): string[] {
	const colors = new Set<string>();
	const add = (value: string | undefined) => {
		if (value && value !== ICON_RECIPE_INK && value !== ICON_RECIPE_PAPER && value !== "none") {
			colors.add(value);
		}
	};
	for (const part of recipe.parts) {
		if (part.kind === "text") {
			add(part.color);
			continue;
		}
		add(part.stroke);
		if (part.kind !== "arrow") add(part.fill);
	}
	return [...colors].sort();
}

export function communityIconWords(recipe: IconRecipe): string[] {
	return recipe.parts.flatMap((part: IconRecipePart) => (part.kind === "text" ? [part.text] : []));
}

function canonicalJson(value: unknown): string {
	if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
	if (value !== null && typeof value === "object") {
		const entries = Object.entries(value as Record<string, unknown>)
			.filter(([, entry]) => entry !== undefined)
			.sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0));
		return `{${entries.map(([key, entry]) => `${JSON.stringify(key)}:${canonicalJson(entry)}`).join(",")}}`;
	}
	return JSON.stringify(value);
}

export const communityIconHash = (recipe: IconRecipe) =>
	Digest.Digest.use((digest) =>
		digest.digestHex(Digest.sha256, new TextEncoder().encode(canonicalJson(recipe))),
	);
