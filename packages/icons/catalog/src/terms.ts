import commonWordsJson from "./generated/common-words.json" with { type: "json" };

const COMMON_TECH_WORDS = [
	"antigravity",
	"api",
	"dataflow",
	"datastore",
	"datastream",
	"filestore",
	"genomics",
	"json",
	"jwt",
	"memorystore",
	"meta",
	"nitro",
	"observability",
	"onboarding",
	"ontology",
	"profiler",
	"pubsub",
	"pwa",
	"readme",
	"remix",
	"serverless",
	"submodel",
	"turbo",
	"xml",
	"yaml",
];

const COMMON_WORDS: ReadonlySet<string> = new Set([...commonWordsJson, ...COMMON_TECH_WORDS]);
const GENERIC_TECH_WORDS: ReadonlySet<string> = new Set(COMMON_TECH_WORDS);

export function isGenericTechWord(lower: string): boolean {
	return GENERIC_TECH_WORDS.has(lower);
}

const ENGLISH_WORDS: ReadonlySet<string> = new Set(commonWordsJson);

export function isEnglishWord(lower: string): boolean {
	return ENGLISH_WORDS.has(lower);
}

const WORD = /[A-Za-z0-9.+#]+/gu;

export function wordsOf(segment: string): string[] {
	return [...segment.matchAll(WORD)]
		.map(([word]) => word.replace(/^\.+|\.+$/gu, ""))
		.filter(Boolean);
}

export function termTokens(value: string): string[] {
	return wordsOf(value).map((word) => word.toLocaleLowerCase());
}

export function isDistinctiveWord(lower: string): boolean {
	return /[0-9.+#]/u.test(lower) || (lower.length >= 3 && !COMMON_WORDS.has(lower));
}
