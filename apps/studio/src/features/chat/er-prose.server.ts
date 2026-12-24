import "@tanstack/react-start/server-only";

const CODE_BLOCK = /(```[\s\S]*?(?:```|$(?![\s\S]))|^[{[][\s\S]*[}\]][ \t]*$)/mu;
const SENTENCE = /\S.*?(?:[.!?](?=\s|$)|$)\s*/gmu;
const CARDINALITY =
	/\b(?:zero|one|many|[01mn])[\s-](?:or|to)[\s-](?:one|many|more|[1mn])\b|\b[01]\.\.(?:[1*mn]|many\b)|\b[1mn]:[1mn]\b/iu;
const MARKS =
	/\b(?:circles?|bars?|crow['’]?s[\s-]f(?:oo|ee)t|markers?|cardinalit(?:y|ies)|consistent|conflict)\b/iu;
const COUNTS =
	/\b(?:each|every|one|many|multiple|several|per|zero|single|optional|mandatory|required|must|(?<!\byou )(?:may|can))\b/iu;
const ENDS = /\b(?:ends?|sides?)\b/iu;
const KEYS = /\b(?:(?:primary|foreign|composite)\s+keys?|[pf]ks?)\b/iu;
const CONSTRAINTS = /\b(?:nullable|unique(?:ness)?|uk|not[\s-]null)\b/iu;
const WHAT_CHANGED =
	/\b(?:remov(?:e[ds]?|ing)|dropp(?:ed|ing)|gone|no longer|remains?|still (?:there|present|in place|unique|has))\b/iu;
const ASKS_ABOUT_MARKS =
	/\b(?:marks?|markers?|circles?|bars?|visuals?|notation|cardinalit(?:y|ies))\b/iu;
const ASKS_ABOUT_KEYS = /\b(?:keys?|[pf]ks?)\b/iu;
const ASKS_ABOUT_CONSTRAINTS =
	/\b(?:null(?:able)?|unique(?:ness)?|constraints?|suggest\w*|recommend\w*|improve\w*)\b/iu;
const REFERS_BACK =
	/^(?:(?:so|and|but|because) )?(?:that|this|it|they|these|those|which)\b|^(?:want|should|shall|would|do|can|could)\b.*\b(?:that|this|it|them|those|these)\b.*\?\s*$/iu;
const SAYS_IT_AGREES =
	/\bmatch(?:es)?\b.*\b(?:your|you|request|sentences?|rules?)\b|\b(?:as|what) you (?:specified|asked|requested|described|stated|wrote)\b/iu;
const OFFERS =
	/^(?:want|would you|should|shall|do you)\b(?!.*\b(?:since|because|now that)\b).*\?\s*$/iu;
const ACKNOWLEDGES = /^(?:done|added|updated|saved|ok(?:ay)?|sure|great|got it|all set)[.!]?\s*$/iu;

/** Removes introductions such as "The tables connect like this:" whose list is gone. */
function withoutEmptyIntroductions(text: string, codeFollows: boolean): string {
	const lines = text.split("\n");
	return lines
		.filter((line, index) => {
			if (!/:\s*$/u.test(line)) return true;
			const next = lines.slice(index + 1).find((later) => later.trim() !== "");
			return next === undefined ? codeFollows : /^\s*(?:[-*•|]|\d+[.)])/u.test(next);
		})
		.join("\n");
}

/**
 * Removes what the model says about ends, row counts, the keys of named tables and agreement with
 * the request. The model often
 * states these wrongly around a correct diagram, so the reply takes them from the diagram instead.
 */
export function withoutDiagramClaims(about: {
	readonly entities: readonly string[];
	readonly fields: readonly string[];
	readonly asks: readonly string[];
	readonly tellsUniqueness: boolean;
}): (text: string) => string {
	const stems = about.entities.map((name) => name.toLowerCase().replace(/(?<=..)(?:y|s)$/u, ""));
	const fields = new Set(about.fields.map((name) => name.toLowerCase()));
	const asksAbout = (topic: RegExp) => about.asks.some((ask) => topic.test(ask));
	const asksAboutMarks = asksAbout(ASKS_ABOUT_MARKS) || asksAbout(CARDINALITY);
	const [asksAboutKeys, asksAboutConstraints] = [
		asksAbout(ASKS_ABOUT_KEYS),
		asksAbout(ASKS_ABOUT_CONSTRAINTS),
	];
	const isClaim = (sentence: string) => {
		const words = sentence.toLowerCase();
		const named = stems.some((name) => words.includes(name));
		const namesField = words.match(/[\p{L}\p{N}_-]+/gu)?.some((word) => fields.has(word)) ?? false;
		return (
			SAYS_IT_AGREES.test(sentence) ||
			((MARKS.test(sentence) || CARDINALITY.test(sentence)) && (named || !asksAboutMarks)) ||
			(named && COUNTS.test(sentence) && !OFFERS.test(sentence)) ||
			((named || /\brelationships?\b/iu.test(sentence)) && ENDS.test(sentence)) ||
			((named || namesField) && !asksAboutKeys && KEYS.test(sentence)) ||
			(about.tellsUniqueness && CONSTRAINTS.test(sentence) && WHAT_CHANGED.test(sentence)) ||
			((named || namesField) && !asksAboutConstraints && CONSTRAINTS.test(sentence))
		);
	};
	return (text) => {
		let removedPrevious = false;
		const parts = text.split(CODE_BLOCK);
		return parts
			.map((part, index) => {
				const isCode = index % 2 === 1;
				if (isCode) return part;
				const kept = part.replaceAll(SENTENCE, (sentence) => {
					removedPrevious =
						isClaim(sentence) || (removedPrevious && REFERS_BACK.test(sentence.trim()));
					return removedPrevious || ACKNOWLEDGES.test(sentence) ? "" : sentence;
				});
				return withoutEmptyIntroductions(kept, index < parts.length - 1).trim();
			})
			.filter(Boolean)
			.join("\n\n");
	};
}
