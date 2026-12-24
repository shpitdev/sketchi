import "@tanstack/react-start/server-only";

const CODE_BLOCK = /(```[\s\S]*?(?:```|$(?![\s\S]))|^[{[][\s\S]*[}\]][ \t]*$)/mu;
const SENTENCE = /\S.*?(?:[.!?](?=\s|$)|$)\s*/gmu;
const CARDINALITY =
	/\b(?:zero|one|many|[01mn])[\s-](?:or|to)[\s-](?:one|many|more|[1mn])\b|\b[01]\.\.(?:[1*mn]|many\b)|\b[1mn]:[1mn]\b/iu;
const MARKS =
	/\b(?:circles?|bars?|crow['’]?s[\s-]f(?:oo|ee)t|markers?|cardinalit(?:y|ies)|consistent|conflict)\b/iu;
const COUNTS =
	/\b(?:each|every|one|many|multiple|several|per|zero|single|optional|mandatory|required|must|(?:may|can) (?:only|have|own|hold|belong|be))\b/iu;
const ENDS = /\b(?:ends?|sides?)\b/iu;
const KEYS = /\b(?:(?:primary|foreign|composite)\s+keys?|[pf]ks?)\b/iu;
const CONSTRAINTS = /\b(?:nullable|unique(?:ness)?|uk|not[\s-]null)\b/iu;
const MAY_BE_EMPTY = /\bnull(?:able|s)?\b/iu;
const WHAT_CHANGED =
	/\b(?:remov(?:e[ds]?|ing)|dropp(?:ed|ing)|gone|no longer|remains?|still (?:there|present|in place|unique|has))\b/iu;
const ASKS_ABOUT_MARKS =
	/\b(?:marks?|markers?|circles?|bars?|visuals?|notation|cardinalit(?:y|ies))\b/iu;
const ASKS_ABOUT_KEYS = /\b(?:keys?|[pf]ks?)\b/iu;
const ASKS_ABOUT_CONSTRAINTS =
	/\b(?:null(?:able)?|require[ds]?|mandatory|unique(?:ness)?|constraints?|suggest\w*|recommend\w*|improve\w*)\b/iu;
const REFERS_BACK =
	/^(?:so|therefore|thus|hence|consequently|as a result)\b|^(?:(?:and|but|because) )?(?:that|this|it|they|these|those|which)\b|^(?:want|should|shall|would|do|can|could)\b.*\b(?:that|this|it|them|those|these)\b.*\?\s*$/iu;
const SAYS_IT_AGREES =
	/\bmatch(?:es)?\b.*\b(?:your|you|request|sentences?|rules?)\b|\b(?:as|what) you (?:specified|asked|requested|described|stated|wrote)\b/iu;
const OFFERS =
	/^(?:want|would you|should|shall|do you)\b(?!.*\b(?:since|because|now that)\b).*\?\s*$/iu;
const LEADING_MARKS = /^(?:[-*•>]\s+|\d+[.)]\s+|[*_("'“])+/u;
const SPEAKS_ABOUT_THE_USER =
	/^(?:(?:so|ok(?:ay)?|now|since|because),? )*the user(?:['’]s (?:request|prompt|message|spec\w*)|(?: has| is| also| just| clearly| already)* (?:g[ia]ve[ns]?|want(?:s|ed)?|ask(?:s|ed|ing)?|provid(?:es|ed|ing)|specif(?:ies|ied|ying)|sa(?:ys|id)|request(?:s|ed|ing)?|describ(?:es|ed|ing)|stat(?:es|ed|ing)))\b/iu;
const PLANS =
	/^(?:wait|hmm+)\b|^(?:(?:so|ok(?:ay)?|now|first|next|then|alright|right|great|sure|wait|hmm|actually)[,.!—–-]*\s+)*(?:(?:let me(?! know)|let['’]s|I(?:['’]ll|['’]m going to| will| am going to| need to| have to| should| must)(?! (?:note|mention|warn|point out)\b))\b|(?:sketching|drawing|mapping|(?:building|creating) (?:it|this|that|the|your|an?))\b)/iu;
const EXPLAINS_A_RETRY =
	/\b(?:fix\w*|correct(?:ing|ed)?|repair\w*|reject\w*|fail\w*|missing|invalid|errors?|retry\w*|try(?:ing)? again)\b/iu;
const ANSWERS_AFTER_COLON = /:\s+\S+\s+\S+/u;
const OFFERS_MORE =
	/^(?:(?:and|also|next),? )?(?:(?:want|would you|shall|do you want|should (?:I|we)|let me know|just (?:say|ask)|say the word|feel free|if you(?:['’]d| would)? (?:want|like|need|prefer|wish))\b|(?:I|we) (?:can|could)\b(?!['’]| (?:not|only)\b))|\b(?:refinement|next step)\b/iu;
const ACKNOWLEDGES = /^(?:done|added|updated|saved|ok(?:ay)?|sure|great|got it|all set)[.!]?\s*$/iu;

const BUILD_NOUN =
	/\b(?:the|my|its|this|that|your|last|final|first)\s+(?:[\w-]+\s+){0,2}?(notice|tool|build|builder|call|payload|response|validator|validation|output|result|input|submission)s?\b/giu;
const BUILD_VERB =
	/\b(?:accept|reject|succeed|pass|fail|return|sa(?:ys|id)|report|relay|state[sd]?\b|indicat|confirm|warn|correct|adjust|overr(?:ide|ode)|flag|sent\b|send|submit|treat|trust|defer|follow|go(?:ing|es)? (?:by|with)|differ|conflict|complet|finish|authoritative|stands?\b|per\b|according)/iu;
const WHAT_I_SENT =
	/\b(?:what|than|the (?:values?|ends?|version)) I(?:['’]d| had| have)? (?:sent|submitted|passed)\b/iu;
const ASKS_ABOUT_THE_BUILD =
	/\b(?:notices?|builds?|tool|calls?|results?|correct\w*|chang\w*|differ\w*|happen\w*|summar\w*)\b/iu;
const TELLS_A_CHANGE =
	/\b(?:add(?:ed|s)?|remov(?:ed|es)|dropped|now|kept|unchanged|updated|changed|saved)\b/iu;
const DIAGRAM_PART =
	/\b(?:canvas|relationships?|entit(?:y|ies)|tables?|fields?|columns?|keys?)\b/iu;
const REPORT_WORDS = new Set(
	"a an the i i've we we've you your it its is are was were be been has have had and or with to of in on as by from for both all each every other still also now new existing current so this that these those there no not any too well only just add added adds remove removed removes dropped keep kept keeps stay stays stayed remain remains unchanged same intact updated changed saved done draw drew drawn created made built include includes including contain contains consist consists show shows join joins joined link links linked connect connects connected relate relates related between through field fields column columns table tables entity entities relationship relationships label labels labeled labelled named called type types key keys foreign primary nullable required non-unique unique diagram schema erd er text date canvas".split(
		" ",
	),
);

const NOTICE = /^[\s>*_-]*(?:warning|note)\b[*_]*:/iu;

const wordsOf = (text: string): readonly string[] =>
	text
		.toLowerCase()
		.replaceAll(/[\\*`]/gu, "")
		.replaceAll("’", "'")
		.match(/[\p{L}\p{N}_][\p{L}\p{N}_'-]*/gu) ?? [];

/**
 * Removes sentences, and those after them that only make sense together with a removed one. The rest
 * of a paragraph such as "Warning: ..." goes with its first sentence.
 */
function withoutSentences(
	text: string,
	isRemoved: (sentence: string) => boolean,
	isAside: (sentence: string) => boolean = () => false,
): string {
	let removedPrevious = false;
	let inRemovedNotice = false;
	const parts = text.split(CODE_BLOCK);
	return parts
		.map((part, index) => {
			const isCode = index % 2 === 1;
			if (isCode) return part;
			const kept = part.replaceAll(SENTENCE, (sentence) => {
				removedPrevious =
					inRemovedNotice ||
					isRemoved(sentence) ||
					(removedPrevious && REFERS_BACK.test(sentence.trim()));
				inRemovedNotice =
					removedPrevious && (inRemovedNotice || NOTICE.test(sentence)) && !sentence.includes("\n");
				return removedPrevious || isAside(sentence) ? "" : sentence;
			});
			return withoutEmptyIntroductions(kept, index < parts.length - 1).trim();
		})
		.filter(Boolean)
		.join("\n\n");
}

const COPIED_FROM = 0.65;
const sentencesOf = (text: string): readonly string[] => text.match(SENTENCE) ?? [];

/** How alike two sentences are, from 0 to 1, by the words they share. */
function sharedWords(left: readonly string[], right: readonly string[]): number {
	const rest = [...right];
	const shared = left.filter((word) => {
		const at = rest.indexOf(word);
		if (at >= 0) rest.splice(at, 1);
		return at >= 0;
	}).length;
	return left.length + right.length === 0 ? 0 : (2 * shared) / (left.length + right.length);
}

/**
 * Removes what the model says after a build about the build itself, such as its tool call or the
 * notice it got back, and what only repeats the report that Studio writes above it.
 */
export function withoutBuildTalk(about: {
	readonly names: readonly string[];
	readonly asks: readonly string[];
	readonly report: string;
	readonly isSpecific: boolean;
}): (text: string) => string {
	const names = new Set(about.names.flatMap(wordsOf));
	const isName = (word: string) => names.has(word) || names.has(`${word}s`);
	const reported = new Set(wordsOf(about.report));
	const asked = new Set(about.asks.flatMap(wordsOf).filter(isName));
	const asksAboutTheBuild = about.asks.some((ask) => ASKS_ABOUT_THE_BUILD.test(ask));
	const isAboutTheBuild = (sentence: string) =>
		WHAT_I_SENT.test(sentence) ||
		(BUILD_VERB.test(sentence) &&
			[...sentence.matchAll(BUILD_NOUN)].some(([, noun = ""]) => !isName(noun.toLowerCase())));
	const isRepeated = (sentence: string) => {
		const words = wordsOf(sentence);
		return (
			about.isSpecific &&
			reported.size > 0 &&
			(words.some(isName) || DIAGRAM_PART.test(sentence)) &&
			words.every(
				(word) =>
					reported.has(word) || REPORT_WORDS.has(word) || isName(word) || word.includes("_"),
			) &&
			(TELLS_A_CHANGE.test(sentence) || !words.some((word) => asked.has(word)))
		);
	};
	const statements = sentencesOf(about.report).map(wordsOf);
	/** The model copies earlier replies. Beside an answer only full copies and warnings go. */
	const isCopied = (sentence: string) => {
		const words = wordsOf(sentence);
		return statements.some((statement) => {
			const alike = sharedWords(words, statement);
			return (about.asks.length > 0 && !NOTICE.test(sentence)) || words.length < 5
				? alike === 1
				: alike >= COPIED_FROM;
		});
	};
	return (text) =>
		asksAboutTheBuild
			? withoutSentences(text, isCopied)
			: withoutSentences(
					text,
					(sentence) => isCopied(sentence) || isAboutTheBuild(sentence) || isRepeated(sentence),
				);
}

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
 * Removes the model's planning and what it says about ends, row counts, the keys of named tables
 * and agreement with the request. The model often states these wrongly around a correct diagram, so
 * the reply takes them from the diagram instead.
 */
export function withoutDiagramClaims(about: {
	readonly entities: readonly string[];
	readonly fields: readonly string[];
	readonly asks: readonly string[];
	readonly tellsUniqueness: boolean;
	readonly tellsNullability: boolean;
	readonly keepsOffers: boolean;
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
			(about.tellsNullability && !asksAboutConstraints && MAY_BE_EMPTY.test(sentence)) ||
			((named || namesField) && !asksAboutConstraints && CONSTRAINTS.test(sentence))
		);
	};
	const isAside = (sentence: string) => {
		const words = sentence.replace(LEADING_MARKS, "");
		return (
			SPEAKS_ABOUT_THE_USER.test(words) ||
			(PLANS.test(words) &&
				!EXPLAINS_A_RETRY.test(words) &&
				!(about.asks.length > 0 && ANSWERS_AFTER_COLON.test(words))) ||
			(!about.keepsOffers && OFFERS_MORE.test(words)) ||
			ACKNOWLEDGES.test(words)
		);
	};
	return (text) => withoutSentences(text, isClaim, isAside);
}

/** The part of a text from its first to its last paragraph about something the user asked for. */
export function answeringPart(text: string, asks: readonly string[]): string {
	const wordsIn = (words: string) => words.toLowerCase().match(/\p{L}{5,}/gu) ?? [];
	const asked = new Set(asks.flatMap(wordsIn));
	const answers = (paragraph: string) => wordsIn(paragraph).some((word) => asked.has(word));
	const paragraphs = text.split(/\n{2,}/u);
	const first = paragraphs.findIndex(answers);
	return first < 0
		? ""
		: paragraphs.slice(first, paragraphs.findLastIndex(answers) + 1).join("\n\n");
}

/** The paragraphs without a list, which is how the model writes down its notes on relationships. */
export const plainParagraphs = (text: string): readonly string[] =>
	text
		.split(/\n{2,}/u)
		.filter((paragraph) => paragraph && !/^\s*(?:[-*•|]|\d+[.)])/mu.test(paragraph));
