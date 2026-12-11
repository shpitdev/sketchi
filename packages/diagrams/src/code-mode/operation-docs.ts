export interface CodeExample {
	readonly title: string;
	readonly language: "js" | "json" | "ts";
	readonly code: string;
}

export interface CatalogEntry {
	readonly id: string;
	readonly kind: "operation" | "schema" | "issue" | "example" | "non_goal";
	readonly title: string;
	/** `docs({ topic })` serves the first entry of a topic; `search` finds every entry. */
	readonly topic: string;
	readonly keywords: readonly string[];
	readonly snippet: string;
	readonly content: string;
	readonly examples?: readonly CodeExample[];
}

export interface OrderedCatalogEntry {
	readonly order: number;
	readonly entry: CatalogEntry;
}

/**
 * How an operation appears in the overview index and the execute description. Builders are named
 * in the order given to `describeCodeMode`; helpers are listed by rank.
 */
/** @public */
export type OperationIndex =
	| {
			readonly role: "builder";
			readonly summary: string;
			/** Ends the execute description's sentence about the code parameter, after a comma. */
			readonly executeCaveat?: string;
	  }
	| {
			readonly role: "helper";
			/** The package's helpers use 10, 30, 40 and 50, leaving room for a host's own. */
			readonly rank: number;
			readonly summary: string;
			readonly executeSummary?: string;
	  };

/**
 * What an operation adds to the `code` parameter description: a block of its own, a one-line
 * builder spec listed by rank under the copy rule, or a closing note.
 */
export type CodeParameterText =
	| { readonly kind: "block"; readonly lines: readonly string[] }
	| { readonly kind: "builderSpec"; readonly rank: number; readonly line: string }
	| { readonly kind: "note"; readonly line: string };

export interface RankedLine {
	readonly rank: number;
	readonly line: string;
}

/** An example shown under one of the topics no single operation owns. */
export interface GuideExample {
	readonly topic: "execute" | "agentSequence" | "issues" | "examples";
	readonly rank: number;
	readonly example: CodeExample;
}

export interface OperationDocs {
	readonly index: OperationIndex;
	/** Bullets that follow the helper summaries in the execute description. */
	readonly executeRules?: readonly string[];
	readonly codeParameter?: CodeParameterText;
	readonly entries?: readonly OrderedCatalogEntry[];
	readonly guideExamples?: readonly GuideExample[];
	/** Lines of the issues topic. `describeCodeMode` holds ranks 0, 40 and 70. */
	readonly issueLines?: readonly RankedLine[];
}

/** "a", "a and b" or "a, b and c". */
export function listed(words: readonly string[], conjunction: "and" | "or"): string {
	if (words.length < 2) return words.join("");
	return `${words.slice(0, -1).join(", ")} ${conjunction} ${words.at(-1)}`;
}
