import { Array as Arr, Option as Opt, Order as Ord, String as Str } from "effect";
import { type CatalogEntry, type CodeExample } from "./operation-docs";

export interface TopicDocs {
	readonly topic: string;
	readonly content: string;
	readonly examples: readonly CodeExample[];
}

export interface CatalogSearchHit {
	readonly id: string;
	readonly kind: CatalogEntry["kind"];
	readonly title: string;
	readonly snippet: string;
	readonly score: number;
}

/** The first entry of the topic; an unknown topic reads the overview. */
export function docsForTopic(catalog: readonly CatalogEntry[], topic: string): TopicDocs {
	const fallback = Opt.getOrUndefined(Arr.findFirst(catalog, (entry) => entry.id === "overview"));
	const entry =
		Opt.getOrUndefined(Arr.findFirst(catalog, (entry) => entry.topic === topic)) ?? fallback;
	if (!entry) {
		throw new Error("Code Mode docs catalog is missing an overview entry.");
	}
	return { topic, content: entry.content, examples: entry.examples ?? [] };
}

/** Models read docs as text: types and examples escaped inside a JSON string cost tokens and clarity. */
export function formatTopicDocs(docs: Pick<TopicDocs, "content" | "examples">): string {
	return Arr.join(
		[
			docs.content,
			...Arr.map(
				docs.examples,
				(example) =>
					`Example: ${example.title}\n\`\`\`${example.language}\n${example.code}\n\`\`\``,
			),
		],
		"\n\n",
	);
}

function scoreEntry(entry: CatalogEntry, terms: string[]): number {
	const haystack = Str.toLowerCase(
		Arr.join(
			[
				entry.id,
				entry.kind,
				entry.title,
				entry.topic,
				entry.snippet,
				entry.content,
				...entry.keywords,
			],
			" ",
		),
	);
	return Arr.reduce(terms, 0, (score, term) => {
		if (Str.toLowerCase(entry.id) === term || Str.toLowerCase(entry.topic) === term) {
			return score + 12;
		}
		if (Arr.some(entry.keywords, (keyword) => Str.toLowerCase(keyword) === term)) {
			return score + 8;
		}
		return Str.includes(term)(haystack) ? score + 1 : score;
	});
}

export function searchCatalog(
	catalog: readonly CatalogEntry[],
	search: { readonly query: string; readonly limit: number },
): CatalogSearchHit[] {
	const terms = Arr.filter(Str.split(Str.toLowerCase(search.query), /[^a-z0-9_#-]+/), Boolean);
	return Arr.take(
		Arr.sort(
			Arr.filter(
				Arr.map(catalog, (entry) => ({
					id: entry.id,
					kind: entry.kind,
					title: entry.title,
					snippet: entry.snippet,
					score: scoreEntry(entry, terms),
				})),
				(hit) => hit.score > 0,
			),
			Ord.make(
				(left: CatalogSearchHit, right: CatalogSearchHit) =>
					Ord.Number(right.score, left.score) || Ord.String(left.id, right.id),
			),
		),
		search.limit,
	);
}
