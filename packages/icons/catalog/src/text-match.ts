import { searchIcons, type SearchableIcon } from "./search";
import { isDistinctiveWord, isEnglishWord, isGenericTechWord, termTokens, wordsOf } from "./terms";

const MAX_TEXT_ICON_MATCHES = 24;

interface TextToken {
	readonly lower: string;
	readonly raw: string;
	readonly startsSegment: boolean;
	readonly inTitleCaseSegment: boolean;
	readonly inParentheses: boolean;
}

export interface IconMention<Icon extends SearchableIcon = SearchableIcon> {
	readonly icon: Icon;
	readonly distinctive: boolean;
	readonly labelInitial?: boolean;
	readonly nextWord?: string;
	readonly platform?: boolean;
}

const SEGMENT_BREAK = /(?<=[.!?:])\s+|\n+/u;
function isCapitalized(word: string): boolean {
	return /^[A-Z]/u.test(word) && /[a-z]/u.test(word);
}

function isTitleCase(words: readonly string[]): boolean {
	const capitalized = words.filter(isCapitalized).length;
	return capitalized >= 2 && words.every((word) => !/^[a-z]/u.test(word) || word.length <= 3);
}

/** "Swap Databricks for Snowflake" capitalizes only product names after its first word: a sentence. */
function capitalizesOnlyProducts(
	words: readonly string[],
	products: ReadonlyMap<string, unknown>,
): boolean {
	const names = words.slice(1).filter(isCapitalized);
	return (
		names.every((name) => products.has(phraseKey([name.toLowerCase()]))) &&
		names.some((name) => /[a-z][A-Z]/u.test(name) || isDistinctiveWord(name.toLowerCase()))
	);
}

function tokenize(text: string, products: ReadonlyMap<string, unknown>): TextToken[] {
	return text.split(SEGMENT_BREAK).flatMap((segment) => {
		const words = wordsOf(segment);
		const titleCase = isTitleCase(words) && !capitalizesOnlyProducts(words, products);
		let from = 0;
		return words.map((raw, index) => {
			const at = segment.indexOf(raw, from);
			from = at < 0 ? from : at + raw.length;
			const before = segment.slice(0, Math.max(0, at));
			return {
				lower: raw.toLocaleLowerCase(),
				raw,
				startsSegment: index === 0,
				inTitleCaseSegment: titleCase,
				inParentheses: before.lastIndexOf("(") > before.lastIndexOf(")"),
			};
		});
	});
}

const PLATFORM_BEFORE: ReadonlySet<string> = new Set([
	"at",
	"atop",
	"behind",
	"from",
	"in",
	"into",
	"on",
	"onto",
	"over",
	"through",
	"to",
	"using",
	"via",
	"with",
]);
const PASSIVE_BY: ReadonlySet<string> = new Set([
	"backed",
	"hosted",
	"managed",
	"operated",
	"powered",
	"provided",
	"run",
	"served",
]);
const PLATFORM_AFTER: ReadonlySet<string> = new Set([
	"backed",
	"based",
	"hosted",
	"managed",
	"powered",
]);

function isDistinctive(token: TextToken): boolean {
	return /[a-z][A-Z]/u.test(token.raw) || isDistinctiveWord(token.lower);
}

function isCasedAsName(token: TextToken): boolean {
	return !token.startsSegment && !token.inTitleCaseSegment && isCapitalized(token.raw);
}

/** A dot between single letters stays, so "i.e." never reads as "ie". */
function phraseKey(words: readonly string[]): string {
	return words.map((word) => word.replace(/(?<=[a-z0-9]{2})\.(?=[a-z0-9]{2})/gu, "")).join(" ");
}

interface TermIndex<Icon> {
	readonly icons: Map<string, Icon[]>;
	readonly longestTermWords: number;
	readonly acronyms: ReadonlySet<string>;
	readonly qualifiedOnly: ReadonlySet<string>;
}

const termIndexes = new WeakMap<readonly SearchableIcon[], TermIndex<SearchableIcon>>();

/**
 * Short names that also mean something else ("DBT" is a therapy): free text names the product
 * only with a qualifier ("dbt models", "dbt Cloud") or, in the product's own lower case, beside
 * another product ("Databricks and dbt"), while a label read against logos the request already
 * offers names it bare ("dbt").
 */
const QUALIFIED_ONLY: ReadonlySet<string> = new Set(["dbt"]);

const QUALIFIED_PRODUCT_TERMS: ReadonlySet<string> = new Set([
	"plaid api",
	"honeycomb tracing",
	"honeycomb observability",
	"tableau dashboard",
	"dbt models",
	"dbt core",
	"dbt cloud",
]);

function isAcronym(term: string): boolean {
	return (
		/^[A-Z0-9]+$/u.test(term) &&
		/[A-Z].*[A-Z]/u.test(term) &&
		!isGenericTechWord(term.toLowerCase())
	);
}

/**
 * Diagram tools and notations. A request to Sketchi that names one ("an Excalidraw diagram",
 * "convert this Mermaid flowchart", "a UML class diagram") names the drawing's format or source,
 * not a component to draw, so text never names their marks; a document can still attach one by
 * slug.
 */
const DIAGRAM_MEDIUM_SLUGS: ReadonlySet<string> = new Set([
	"diagramsdotnet",
	"excalidraw",
	"lucid",
	"mermaid",
	"tldraw",
	"uml",
]);

function termIndex<Icon extends SearchableIcon>(icons: readonly Icon[]): TermIndex<Icon> {
	const cached = termIndexes.get(icons);
	if (cached) return cached as TermIndex<Icon>;
	const index = new Map<string, Icon[]>();
	const acronyms = new Set<string>();
	const qualifiedOnly = new Set<string>();
	let longest = 1;
	const add = (term: string, icon: Icon) => {
		const words = termTokens(term);
		const key = phraseKey(words);
		if (!key) return;
		longest = Math.max(longest, words.length);
		if (isAcronym(term)) acronyms.add(key);
		if (QUALIFIED_ONLY.has(key)) qualifiedOnly.add(key);
		const entries = index.get(key) ?? [];
		if (!entries.includes(icon)) entries.push(icon);
		index.set(key, entries);
	};
	for (const icon of icons) {
		if (DIAGRAM_MEDIUM_SLUGS.has(icon.slug)) continue;
		add(icon.slug.replaceAll("-", " "), icon);
		add(icon.name, icon);
		for (const alias of icon.aliases) add(alias, icon);
	}
	const built = { icons: index, longestTermWords: longest, acronyms, qualifiedOnly };
	termIndexes.set(icons, built);
	return built;
}

export function matchIconMentions<Icon extends SearchableIcon>(
	text: string,
	icons: readonly Icon[],
	limit = MAX_TEXT_ICON_MATCHES,
	options: {
		readonly labelInitial?: boolean;
		readonly alwaysNamed?: ReadonlySet<string>;
		readonly offered?: boolean;
	} = {},
): IconMention<Icon>[] {
	const { icons: index, longestTermWords: longest, acronyms, qualifiedOnly } = termIndex(icons);
	const tokens = tokenize(text, index);
	const besideProduct = tokens.some(
		(token) => index.has(token.lower) && !qualifiedOnly.has(token.lower) && isDistinctive(token),
	);
	const mentions: IconMention<Icon>[] = [];
	const seen = new Map<string, number>();
	for (let start = 0; start < tokens.length && mentions.length < limit;) {
		let matched = 0;
		for (let length = Math.min(longest, tokens.length - start); length > 0; length -= 1) {
			const phraseTokens = tokens.slice(start, start + length);
			const key = phraseKey(phraseTokens.map((token) => token.lower));
			const entries = index.get(key);
			if (!entries) continue;
			const isBareName =
				besideProduct && phraseTokens.every((token) => QUALIFIED_ONLY.has(token.raw));
			if (qualifiedOnly.has(key) && options.offered !== true && !isBareName) continue;
			const acronym =
				phraseTokens.length === 1 && acronyms.has(key) && isAcronym(phraseTokens[0]!.raw);
			const distinctive =
				acronym || QUALIFIED_PRODUCT_TERMS.has(key) || phraseTokens.some(isDistinctive);
			// A product the request names by an everyday word it never uses otherwise is that
			// product here, however the phrase is cased; its name counts, not a looser alias.
			const cased =
				phraseTokens.some(isCasedAsName) ||
				entries.some(
					(icon) =>
						options.alwaysNamed?.has(icon.slug) === true &&
						phraseKey(termTokens(icon.name)) === key,
				);
			const first = phraseTokens[0];
			const labelInitial =
				!distinctive &&
				!cased &&
				options.labelInitial === true &&
				start === 0 &&
				first !== undefined &&
				isCapitalized(first.raw);
			if (!distinctive && !cased && !labelInitial) continue;
			const best = searchIcons(entries, {
				query: phraseTokens.map((token) => token.lower).join(" "),
			})[0]?.icon;
			const earlier = best ? seen.get(best.slug) : undefined;
			if (best && earlier === undefined) {
				seen.set(best.slug, mentions.length);
				const nextWord = labelInitial ? tokens[start + length]?.lower : undefined;
				const before = tokens[start - 1]?.lower ?? "";
				const after = tokens[start + length]?.lower ?? "";
				// "Vercel-hosted" and "on Vercel" name the platform; so does "hosted by Supabase", while
				// the name before that clause ("Postgres hosted by Supabase") is the product.
				const passive = tokens[start + length + 1]?.lower === "by";
				const platform =
					first?.inParentheses === true ||
					PLATFORM_BEFORE.has(before) ||
					(before === "by" && PASSIVE_BY.has(tokens[start - 2]?.lower ?? "")) ||
					(PLATFORM_AFTER.has(after) && !passive);
				mentions.push({
					icon: best,
					distinctive,
					...(labelInitial ? { labelInitial } : {}),
					...(nextWord ? { nextWord } : {}),
					...(platform ? { platform } : {}),
				});
			} else if (best && distinctive && earlier !== undefined) {
				const { platform } = mentions[earlier] ?? {};
				mentions[earlier] = { icon: best, distinctive, ...(platform ? { platform } : {}) };
			}
			matched = length;
			break;
		}
		start += Math.max(1, matched);
	}
	return mentions;
}

function matchIconsInText<Icon extends SearchableIcon>(
	text: string,
	icons: readonly Icon[],
	limit = MAX_TEXT_ICON_MATCHES,
): Icon[] {
	return matchIconMentions(text, icons, limit).map(({ icon }) => icon);
}

export function logoNamedByLabel<Icon extends SearchableIcon>(
	label: string,
	icons: readonly Icon[],
): Icon | undefined {
	const [mention, ...others] = matchIconMentions(label, icons, 2);
	return mention?.distinctive && others.length === 0 ? mention.icon : undefined;
}

export interface LabelLogos<Icon extends SearchableIcon = SearchableIcon> {
	readonly named: readonly Icon[];
	readonly possible: readonly Icon[];
}

const TECH_NOUNS: ReadonlySet<string> = new Set(
	[
		"api",
		"app",
		"backend",
		"bot",
		"broker",
		"bucket",
		"cache",
		"client",
		"cluster",
		"database",
		"frontend",
		"function",
		"gateway",
		"job",
		"pipeline",
		"queue",
		"sdk",
		"server",
		"service",
		"topic",
		"webhook",
		"worker",
	].flatMap((noun) => [noun, `${noun}s`]),
);

/**
 * Marks a tech noun never rescues. Cloud vendors' generic service marks ("Storage",
 * "Compute", "Batch", "Glue") would read "Storage service" as that one product, and some
 * English words name a generic technology before a tech noun ("Edge function", "Stream
 * worker", "Sync function"). Nor does a label that is only the word: a node called "Batch"
 * or "Home" names a step or a page, not a cloud vendor's product.
 */
const GENERIC_COLLECTIONS: ReadonlySet<string> = new Set([
	"aws",
	"aws-resources",
	"databricks",
	"gcp",
	"gcp-products",
	"snowflake",
]);
const GENERIC_TECH_SLUGS: ReadonlySet<string> = new Set([
	"automatic",
	"edge",
	"processing",
	"stream",
	"sync",
]);

function isGenericMark(icon: SearchableIcon): boolean {
	return GENERIC_COLLECTIONS.has(icon.collection) || GENERIC_TECH_SLUGS.has(icon.slug);
}

function namesProduct(mention: IconMention): boolean {
	const generic = GENERIC_COLLECTIONS.has(mention.icon.collection);
	if (mention.nextWord === undefined)
		return !(generic && isEnglishWord(mention.icon.name.toLowerCase()));
	return TECH_NOUNS.has(mention.nextWord) && !generic && !GENERIC_TECH_SLUGS.has(mention.icon.slug);
}

export function labelLogos<Icon extends SearchableIcon>(
	label: string,
	icons: readonly Icon[],
	options: Pick<
		NonNullable<Parameters<typeof matchIconMentions>[3]>,
		"alwaysNamed" | "offered"
	> = {},
): LabelLogos<Icon> {
	const mentions = matchIconMentions(label, icons, MAX_TEXT_ICON_MATCHES, {
		...options,
		labelInitial: true,
	});
	const step = (mention: IconMention<Icon>) =>
		mention.labelInitial === true && !namesProduct(mention);
	const names = mentions.filter((mention) => !step(mention));
	return {
		named: primaryFirst(names).map((mention) => mention.icon),
		possible: mentions.filter(step).map((mention) => mention.icon),
	};
}

function primaryFirst<Mention extends IconMention>(mentions: readonly Mention[]): Mention[] {
	// An everyday word that is also a generic product ("Edge function", "Storage service") never
	// outranks an unmistakable name, even the platform's.
	const generic = (mention: Mention) => !mention.distinctive && isGenericMark(mention.icon);
	const rank = (mention: Mention) =>
		generic(mention) ? 4 : (mention.platform ? 2 : 0) + (mention.distinctive ? 0 : 1);
	return [...mentions].sort((left, right) => rank(left) - rank(right));
}

export interface NamedLogo {
	readonly aliases?: readonly string[];
	readonly collection: string;
	readonly name: string;
	readonly slug: string;
	readonly alwaysNamed?: true;
}

function usesAsWord(tokens: readonly TextToken[], icon: SearchableIcon): boolean {
	return [icon.slug.replaceAll("-", " "), icon.name, ...icon.aliases].some((term) => {
		const words = termTokens(term);
		const key = phraseKey(words);
		return tokens.some((_, start) => {
			const phrase = tokens.slice(start, start + words.length);
			return (
				phrase.length === words.length &&
				!phrase.some(isCasedAsName) &&
				phraseKey(phrase.map((token) => token.lower)) === key
			);
		});
	});
}

/** `/api/v1/generate`, Studio chat and the scenario evals all offer exactly this list. */
export function logosNamedInText(text: string, icons: readonly SearchableIcon[]): NamedLogo[] {
	const tokens = tokenize(text, termIndex(icons).icons);
	return matchIconsInText(text, icons).map((icon) => ({
		...(icon.aliases.length > 0 ? { aliases: icon.aliases } : {}),
		collection: icon.collection,
		name: icon.name,
		slug: icon.slug,
		...(!termTokens(icon.name).some(isDistinctiveWord) &&
		!isGenericMark(icon) &&
		!usesAsWord(tokens, icon)
			? { alwaysNamed: true as const }
			: {}),
	}));
}
