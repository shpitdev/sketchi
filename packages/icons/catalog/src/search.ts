import { canonicalIconSlug } from "./folded-slugs";
import { formatCollectionLabel, type SketchiIcon } from "./manifest";
import { isDistinctiveWord, termTokens } from "./terms";

export interface IconSearchOptions {
	readonly collection?: string;
	readonly limit?: number;
	readonly query?: string;
}

export type SearchableIcon = Pick<
	SketchiIcon,
	"aliases" | "collection" | "keywords" | "name" | "slug"
>;

export interface RankedIcon<Icon extends SearchableIcon = SketchiIcon> {
	readonly icon: Icon;
	readonly rank: number;
}

function normalizeIconQuery(value: string): string {
	return value.trim().toLocaleLowerCase().replace(/\s+/gu, " ");
}

function containsQuery(values: readonly string[], query: string): boolean {
	return values.some((value) => normalizeIconQuery(value).includes(query));
}

function iconSearchTermRank(icon: SearchableIcon, searchTerm: string): number | null {
	const slug = normalizeIconQuery(icon.slug);
	const name = normalizeIconQuery(icon.name);
	const collection = normalizeIconQuery(icon.collection);
	const collectionName = normalizeIconQuery(formatCollectionLabel(icon.collection));

	if (slug === searchTerm) {
		return 0;
	}
	if (name.startsWith(searchTerm)) {
		return 1;
	}
	if (containsQuery(icon.aliases, searchTerm)) {
		return 2;
	}
	if (
		slug.includes(searchTerm) ||
		name.includes(searchTerm) ||
		containsQuery(icon.keywords, searchTerm)
	) {
		return 3;
	}
	if (collection.includes(searchTerm) || collectionName.includes(searchTerm)) {
		return 4;
	}
	return null;
}

function iconSearchRank(icon: SearchableIcon, normalizedQuery: string): number | null {
	if (normalizedQuery.length === 0) {
		return 5;
	}

	const phraseRank = iconSearchTermRank(icon, normalizedQuery);
	if (phraseRank !== null) {
		return phraseRank;
	}

	const queryTokens = normalizedQuery.split(/\s+/u);
	if (queryTokens.length === 1) {
		return null;
	}

	let combinedRank = 0;
	for (const token of queryTokens) {
		const tokenRank = iconSearchTermRank(icon, token);
		if (tokenRank === null) {
			return null;
		}
		combinedRank = Math.max(combinedRank, tokenRank);
	}
	return combinedRank;
}

/** Must rank below every whole-query tier. */
export const PARTIAL_QUERY_RANK = 6;

const MAX_PARTIAL_TOKENS = 4;

const VENDOR_COLLECTIONS: ReadonlySet<string> = new Set(["cloud-platforms", "cloud-vendors"]);

function compactTerm(value: string): string {
	return value.toLocaleLowerCase().replace(/[^a-z0-9+#]/gu, "");
}

const termIndexes = new WeakMap<readonly SearchableIcon[], Map<string, SearchableIcon[]>>();

function compactTermIndex<Icon extends SearchableIcon>(
	icons: readonly Icon[],
): Map<string, Icon[]> {
	const cached = termIndexes.get(icons);
	if (cached) return cached as Map<string, Icon[]>;
	const index = new Map<string, Icon[]>();
	for (const icon of icons) {
		for (const term of new Set([icon.slug, icon.name, ...icon.aliases].map(compactTerm))) {
			if (!term) continue;
			const entries = index.get(term) ?? [];
			entries.push(icon);
			index.set(term, entries);
		}
	}
	termIndexes.set(icons, index);
	return index;
}

interface PartialMatch<Icon> {
	readonly icon: Icon;
	readonly length: number;
	readonly start: number;
	readonly termRank: number;
	readonly vendor: boolean;
}

function partialQueryMatches<Icon extends SearchableIcon>(
	icons: readonly Icon[],
	query: string,
	collection: string | undefined,
): RankedIcon<Icon>[] {
	const tokens = termTokens(query);
	const index = compactTermIndex(icons);
	const matches = new Map<string, PartialMatch<Icon>>();
	for (let length = Math.min(MAX_PARTIAL_TOKENS, tokens.length); length > 0; length -= 1) {
		for (let start = 0; start + length <= tokens.length; start += 1) {
			const part = tokens.slice(start, start + length);
			const distinctive = part.some(isDistinctiveWord);
			for (const icon of index.get(compactTerm(part.join(""))) ?? []) {
				const vendor = VENDOR_COLLECTIONS.has(icon.collection);
				const spellsSlug = part.length > 1 && part.join("") === icon.slug;
				if (matches.has(icon.slug) || (!distinctive && !vendor && !spellsSlug)) continue;
				if (collection && icon.collection !== collection) continue;
				const termRank = iconSearchTermRank(icon, part.join(" ")) ?? PARTIAL_QUERY_RANK;
				matches.set(icon.slug, { icon, length, start, termRank, vendor });
			}
		}
	}
	return [...matches.values()]
		.sort(
			(left, right) =>
				right.length - left.length ||
				Number(left.vendor) - Number(right.vendor) ||
				left.start - right.start ||
				left.termRank - right.termRank ||
				left.icon.name.localeCompare(right.icon.name) ||
				left.icon.slug.localeCompare(right.icon.slug),
		)
		.map(({ icon }) => ({ icon, rank: PARTIAL_QUERY_RANK }));
}

export type IconMatch = "exact" | "vendor" | "weak";

const GENERIC_QUERY_WORDS: ReadonlySet<string> = new Set([
	"app",
	"cluster",
	"database",
	"db",
	"icon",
	"logo",
	"server",
	"service",
]);

export function iconMatch(icon: SearchableIcon, query: string): IconMatch {
	const tokens = termTokens(query);
	const named = [tokens, tokens.filter((token) => !GENERIC_QUERY_WORDS.has(token))].map((words) =>
		compactTerm(words.join("")),
	);
	const terms = [icon.slug, icon.name, ...icon.aliases];
	if (terms.some((term) => named.includes(compactTerm(term)))) return "exact";
	const parts = new Set(
		tokens.flatMap((_, start) =>
			tokens
				.slice(start)
				.map((__, end) => compactTerm(tokens.slice(start, start + end + 1).join(""))),
		),
	);
	return terms.some((term) => compactTerm(term) !== "" && parts.has(compactTerm(term)))
		? "vendor"
		: "weak";
}

const VENDOR_NAMES: ReadonlyMap<string, readonly string[]> = new Map([
	["aks", ["azure", "kubernetes"]],
	["amazon", ["aws"]],
	["aws", ["amazon", "amazon web services"]],
	["eks", ["aws", "kubernetes"]],
	["gcp", ["google cloud"]],
	["gke", ["google kubernetes engine", "google cloud", "kubernetes"]],
	["google cloud", ["gcp"]],
	["google kubernetes engine", ["gke", "google cloud", "kubernetes"]],
	["k8s", ["kubernetes"]],
]);

const VENDOR_NAME_TERMS: ReadonlySet<string> = new Set(
	[...VENDOR_NAMES].flatMap(([name, implied]) => [name, ...implied].map(compactTerm)),
);

export function isVendorLogo(icon: SearchableIcon): boolean {
	return (
		VENDOR_COLLECTIONS.has(icon.collection) ||
		[icon.slug, icon.name, ...icon.aliases].some((term) => VENDOR_NAME_TERMS.has(compactTerm(term)))
	);
}

function labelNames(label: string): string[] {
	const tokens = termTokens(label);
	const implied = tokens.flatMap((_, start) =>
		tokens.slice(start).flatMap((__, end) => {
			const part = tokens.slice(start, start + end + 1).join(" ");
			return VENDOR_NAMES.get(part) ?? [];
		}),
	);
	return [label, ...implied];
}

export function isStrayVendorLogo(icon: SearchableIcon, label: string): boolean {
	return isVendorLogo(icon) && labelNames(label).every((name) => iconMatch(icon, name) === "weak");
}

/**
 * Terms two products share, and the mark that answers them: "Lambda" in an
 * architecture is AWS Lambda far more often than Lambda's GPU cloud, whose
 * mark keeps its slug; "Spark" is Apache Spark, not iFlytek's Spark model, and
 * "Kafka" is Apache Kafka before Amazon MSK.
 */
const TERM_OWNERS: ReadonlyMap<string, string> = new Map([
	["kafka", "apachekafka"],
	["lambda", "aws-lambda"],
	["spark", "apachespark"],
]);

export function searchIcons<Icon extends SearchableIcon = SketchiIcon>(
	icons: readonly Icon[],
	options: IconSearchOptions = {},
): readonly RankedIcon<Icon>[] {
	const normalizedQuery = canonicalIconSlug(normalizeIconQuery(options.query ?? ""));
	const collection = options.collection?.trim();
	const limit = Math.max(0, options.limit ?? Number.POSITIVE_INFINITY);

	const owner = TERM_OWNERS.get(normalizedQuery);
	const ranked = icons
		.flatMap((icon) => {
			if (collection && icon.collection !== collection) {
				return [];
			}
			const rank = iconSearchRank(icon, normalizedQuery);
			return rank === null ? [] : [{ icon, rank }];
		})
		.sort(
			(left, right) =>
				Number(right.icon.slug === owner) - Number(left.icon.slug === owner) ||
				left.rank - right.rank ||
				left.icon.name.localeCompare(right.icon.name) ||
				left.icon.slug.localeCompare(right.icon.slug),
		);
	return (
		ranked.length > 0 ? ranked : partialQueryMatches(icons, normalizedQuery, collection)
	).slice(0, limit);
}
