import "@tanstack/react-start/server-only";
import {
	type ErCardinality,
	type ErDiagram,
	type ErEntity,
	type ErField,
	type ErRelationship,
	erEntityName,
	erNameKey,
	parseErEnd,
} from "@sketchi/diagrams/families/er/document";

export type EndCardinalities = Partial<Record<"from" | "to", Statement["cardinality"]>>;

const oneOf = (...forms: readonly string[]) => `(?:${forms.join("|")})`;
const spaced = (text: string) => text.replaceAll(" ", String.raw`\s+`);
const listOf = (item: string) => String.raw`${item}(?:(?:\s*,\s*(?:and\s+)?|\s+and\s+)${item})*`;

const EXACTLY_ONE = spaced(oneOf("exactly (?:one|1)", "one and only one", String.raw`1\.\.1`));
const ZERO_OR_ONE = spaced(
	oneOf(
		String.raw`(?:zero|0)[\s-]or[\s-](?:one|1)`,
		"one or zero",
		String.raw`0\.\.1`,
		"(?:at most|no more than) (?:one|1)",
	),
);
const CIRCLE_AND_BAR = spaced("(?:a )?circle and (?:a )?bar");
const SINGLE_BAR = spaced("(?:a )?single bar");
const ONE_OR_MANY = spaced(
	oneOf(
		String.raw`(?:one|1)[\s-]or[\s-](?:many|more)`,
		String.raw`1\.\.[*n]`,
		"at least (?:one|1)",
	),
);
const ZERO_OR_MANY = oneOf(String.raw`(?:zero|0)[\s-]or[\s-](?:many|more)`, String.raw`0\.\.[*n]`);
const ANY_COUNT = oneOf(EXACTLY_ONE, ZERO_OR_ONE, ONE_OR_MANY, ZERO_OR_MANY, "one", "many");
const countNamed = (words: string): ErCardinality => {
	if (isNamedAs(words, oneOf("one", EXACTLY_ONE))) return "one";
	if (isNamedAs(words, ZERO_OR_ONE)) return "zero-or-one";
	if (isNamedAs(words, ONE_OR_MANY)) return "one-or-many";
	return isNamedAs(words, ZERO_OR_MANY) ? "zero-or-many" : "many";
};
const VERB = spaced(
	oneOf(
		"ha(?:s|ve|ving)",
		"owns?",
		"holds?",
		"belong(?:s|ing)? to",
		"references?",
		"(?:is|be) (?:issued|assigned|linked|tied|owned|held)(?: (?:to|by|with))?",
	),
);
const WORD = String.raw`[\w-]+`;
const MARKER = spaced(
	String.raw`(?:uuid|int|integer|text|string|date|timestamp|pk|fk|uk|unique|non[\s-]?unique|nullable|required|optional|mandatory|not[\s-]null|primary key|foreign key)`,
);
const PARTS =
	"(?:entities|tables|relationships|fields|columns|keys|labels|title|cardinalities|directions?|(?:data )?types)";
const EDIT = "(?:add|remove|rename|drop|delete|change)";
const ITS = "(?:its|their|an?|the)(?: (?:sole|only|single))?";
const HEADING = "(?:entities|relationships|cardinalities)";
const KEEP = "(?:keep|leave|preserve|retain)";
const KEEPING = "(?:keep(?:ing)?|leav(?:e|ing)|preserv(?:e|ing)|retain(?:ing)?)";
const POLITE = spaced(
	"(?:(?:please|can you|could you|now|then|also|still|(?:yes|ok|okay|sure),?) )*",
);
const UNIQUE_KEY = spaced("(?:uniqueness|uk|unique(?: (?:constraint|key|flag|marker|index))?)");
const CLAUSE_START =
	/(?=\b(?:remove|drop|delete|keep|leave|preserve|retain|has|have|draw|create|make|build|sketch|show)\b)/iu;
const KEY_SENTENCE_WORDS = new Set(
	"a an the its their it this that which each every both all has have is are be must should being as to on in of and also too together only sole single same own composite shared share shares primary foreign key keys pk fk column columns field fields references referencing refers points use uses still remain remains stay stays nonunique nullable required optional mandatory uuid int integer text string deliberately intentionally explicitly unique uk uniqueness constraint please make mark set change update switch convert turn again add remove drop delete from but while keep keeping leave leaving preserve preserving retain retaining back".split(
		" ",
	),
);
const KEEP_SENTENCE_WORDS = new Set([
	...KEY_SENTENCE_WORDS,
	..."keep leave preserve retain existing unchanged entities tables relationships cardinalities labels two three four five".split(
		" ",
	),
]);
const PRESERVE_START =
	/^(?:(?:please|also|and|but|while) )*(?:keep(?:ing)?|leav(?:e|ing)|preserv(?:e|ing)|retain(?:ing)?|(?:do not|don['’]t|without) (?:chang|touch|alter|modify|affect)(?:e|ing)?)(?= )/u;
const STAYS = /^(?:everything|all|both|the|every|each)\b.* (?:stays?|remains?) /u;
const PRESERVE_WORDS = new Set(
	"a the its their all both each every any anything everything other others else rest remaining existing current two three four five and or of in on for with as well including is it they are them this these those that exactly completely entirely same unchanged intact untouched alone must should stay stays remain remains entity entities table tables relationship relationships link links cardinality cardinalities direction directions label labels name names type types field fields column columns key keys foreign primary constraint constraints nullability specified stated given requested described listed diagram title @table @column @label".split(
		" ",
	),
);
const MARK_WORD =
	/\b(?:optional|required|mandatory|nullable|unique|zero|one|single|many|more|most|least|circle|bar|crow)\b|\d/iu;
const DIRECTED = "(?:going|running|pointing|directed|represented|drawn|shown|modell?ed|depicted)";
const SEVERAL_LINES =
	"(?:both|them|(?:both|all|these|the|both the|all the) (?:relationships|links|lines))";
const BEFORE_DIRECTION = new RegExp(
	spaced(`\\b(?<lines>${SEVERAL_LINES})(?: (?:as )?${DIRECTED})? $`),
	"iu",
);
const THAT_RELATIONSHIP =
	/\s+(?:through|via|in|by|using)\s+(?:that|this|the\s+same)\s+(?:relationship|link)(?=\s*(?:$|[,.;!]|and\b))/iu;
const REQUEST_TAIL =
	/(?<!\b(?:without|not)|n['’]t)(?:\s*,)?(?:\s+(?:and|but|while))?(?:\s+(?:also|then))?\s+(?=(?:keep(?:ing)?|leav(?:e|ing)|preserv(?:e|ing)|retain(?:ing)?|do\s+not|don['’]t|without|mak(?:e|ing)|mark|set|change|update|add|remove|drop|delete|label|name|call|represent|draw|show|model|depict|(?<!^keep\s+(?:the\s+)?[\w-]+\s+(?:relationship\s+)?)(?:represented|drawn|shown|modelled|depicted|going|running|pointing|directed))\s)/iu;
const UNIQUE_CONSTRAINT = String.raw`unique (?:constraint|key|index)`;
const KEY_WORDS =
	"(?:(?:an?|the|being|and|nullable|required|optional|mandatory|integer|int|uuid|text|string|foreign|primary|key|fk|constraint),? ){0,8}";
const KEY_STATE =
	"(?:(?:non[ -]?|not (?:an? |being )?)?unique|(?:non[ -]?|not[ -])?null(?:able)?|(?:not )?(?:required|optional|mandatory))(?![\\w-])";
/** Words such as "from unique to non-unique" and "required instead of nullable" ask for one state. */
const FORMER_STATE: readonly (readonly [RegExp, string])[] = [
	[
		new RegExp(
			`\\bfrom ${KEY_WORDS}${KEY_STATE},? ${KEY_WORDS}to (?=${KEY_WORDS}${KEY_STATE})`,
			"giu",
		),
		"to ",
	],
	[
		new RegExp(
			`(\\b${KEY_STATE}),? (?:instead of|rather than) (?:an? |being )?${KEY_STATE}`,
			"giu",
		),
		"$1",
	],
	[new RegExp(`^(?:instead of|rather than) (?:being )?${KEY_STATE}, `, "iu"), ""],
];
const withoutFormerState = (sentence: string) =>
	FORMER_STATE.reduce(
		(text, [wording, replacement]) => text.replace(wording, replacement),
		sentence,
	);
const NOT_UNIQUE: readonly (readonly [RegExp, string])[] = [
	[/\b(is|are)n['’]t\b/giu, "$1 not"],
	[/\bnone\b((?:(?!\b(?:none|unique)\b).)*?)\b(is|are) unique\b/giu, "all$1$2 nonunique"],
	[/\bneither\b((?:(?!\b(?:neither|unique)\b).)*?)\b(is|are) unique\b/giu, "both$1$2 nonunique"],
	[
		/(?:^(?:do not|don['’]t) (?:make|mark|set)|\bbut (?:do not|don['’]t) (?:make|mark|set)|\bwithout (?:making|marking|setting)) ([^,;]+?) (?:as )?unique\b/giu,
		"$1 is nonunique",
	],
	[
		new RegExp(
			`^(?:do not|don['’]t) (?:add|put) (?:an?|any) ${UNIQUE_CONSTRAINT} (?:to|on) ([^!]+?)(?=[.!]*$)`,
			"giu",
		),
		"$1 is nonunique",
	],
	[
		new RegExp(`\\b(?:no|without (?:adding )?(?:an?|any)) ${UNIQUE_CONSTRAINT}\\b`, "giu"),
		"nonunique",
	],
	[/(?<!\bnot )\bnon[\s-]?unique\b|\b(?:not|no longer) (?:be )?(?:an? )?unique\b/giu, "nonunique"],
];
/** The sentence with "neither key is unique", "not unique" and the like written as "nonunique". */
const withNonunique = (sentence: string) =>
	NOT_UNIQUE.reduce(
		(text, [wording, replacement]) => text.replaceAll(wording, replacement),
		withoutFormerState(sentence),
	).replaceAll(/\bboth\b.*\bnonunique\b/giu, (text) => text.replaceAll(/\bnor\b/giu, "and"));
const CAN_BE_NULL = /\b(?:can|may) be (?:null|empty)\b/giu;
const NOT_NULL = /\bnot[\s-]null(?:able)?\b/giu;
const SAYS_TYPE = /\(?\b(?:(?:of|with|has|have) )?(?:the |a )?(?:data )?type [\w-]+\)?/giu;
const plainKeyWords = (sentence: string) =>
	withNonunique(sentence)
		.replaceAll(SAYS_TYPE, " ")
		.replaceAll(CAN_BE_NULL, "is nullable")
		.replaceAll(NOT_NULL, "required");
const CONDITIONS = /\?|\b(?:if|unless|until|except|maybe|perhaps|whether|or)\b/iu;
const NONUNIQUE = /\bnonunique\b/iu;
const MENTIONS_UNIQUE = /unique/iu;
const UNIQUE = /\bunique(?:ness)?\b/iu;
const MAX_SENTENCE_LENGTH = 600;

function namePattern(...names: readonly string[]): string {
	const patterns = names.map((name) => {
		const words = name.replaceAll(/(?<=[a-z\d])(?=[A-Z])/gu, " ").toLowerCase();
		const parts = words.match(/[\p{L}\p{N}]+/gu) ?? [];
		const last = parts.pop() ?? "";
		const plural = /(?:ies|y)$/iu.test(last)
			? `${last.replace(/(?:ies|y)$/iu, "")}(?:y|ies|ys)`
			: `${last.replace(/(?<=ss|x|ch|sh)es$|(?<!s)s$/iu, "")}(?:s|es)?`;
		return [...parts, plural].join(String.raw`[\s_-]*`);
	});
	return oneOf(...new Set(patterns));
}

const wholeName = (name: string) => String.raw`(?<![\w.-])${name}(?!['\w-]|\.\w)`;
export const entityPattern = (entity: ErEntity) => namePattern(entity.id, erEntityName(entity));

const entityAt = (diagram: ErDiagram, end: string) =>
	diagram.entities.find((entity) => entity.id === parseErEnd(end).entity);

/** The verb a relationship label such as "writes books" starts with. */
function labelVerb(label: string | undefined): string | undefined {
	const verb = /^\s*(\p{L}{2,}?)s?(?![\p{L}\p{N}])/u.exec(label?.toLowerCase() ?? "")?.[1];
	const isKnown = [verb, `${verb}s`].some((form) => new RegExp(`^${VERB}$`, "iu").test(form ?? ""));
	return verb && !isKnown ? `${verb}s?` : undefined;
}

/** What "reviewer", "reviews" and "reviewed by" have in common. */
const rootOf = (word: string) =>
	word
		.toLowerCase()
		.replace(/[\s_-]+by$/u, "")
		.replace(/(?:[eo]rs?|e[sd]?|s|ing)$/u, "");

/** The noun for whoever does what a verb says, as "manager" for "manages", without its ending. */
const stemOf = (word: string) => word.toLowerCase().replace(/(?:e|er|or)$/u, "");

/** The pattern for "managing", from the one for "manages". */
const participle = (verb: string) => `${verb.replace(/e?s\?$/u, "")}e?ing`;

/** A verb as the user may write it, also in "is managed by" and "managing". */
const formsOfVerb = (verb: string | undefined) =>
	verb ? oneOf(verb, verb.replace(/s\?$/u, "e?d"), participle(verb)) : "(?!)";

const doneBy = (role: string) => /^(\p{L}+)ed[\s_-]+by$/iu.exec(role)?.[1]?.toLowerCase();

/** "Reviews" for "reviewed by". */
const roleVerb = (role: string) => {
	const stem = doneBy(role);
	const isKnown = [`${stem}s`, `${stem}es`].some((verb) => isNamedAs(verb, VERB));
	return stem && !isKnown ? `${stem}e?s?` : undefined;
};

/** "Reviewer" for "reviewed by". */
const agentNoun = (role: string): readonly string[] => {
	const stem = doneBy(role);
	return stem ? [`${stem}[eo]rs?`] : [];
};

interface ForeignKeyRole {
	readonly name: string;
	readonly role: string;
	readonly owner: ErEntity;
	readonly field: ErField;
}

const isNamedAs = (name: string, pattern: string) => new RegExp(`^${pattern}$`, "iu").test(name);

/** Whether a column is a foreign key, which a call may show only by drawing a relationship from it. */
const refersToRow = ({ relationships }: ErDiagram, owner: ErEntity, field: ErField) =>
	field.fk === true ||
	(!field.pk &&
		relationships.some(({ from, to }) =>
			[from, to].some((end) => {
				const { entity, field: named } = parseErEnd(end);
				return (
					entity === owner.id && named !== undefined && erNameKey(named) === erNameKey(field.name)
				);
			}),
		));

/** Words such as "reviewer" for the row that a foreign key reviewer_id or reviewed_by_id refers to. */
export function foreignKeyRoles(diagram: ErDiagram): readonly ForeignKeyRole[] {
	const { entities } = diagram;
	return entities.flatMap((owner) =>
		owner.fields.flatMap((field) => {
			const spelled = field.name.replaceAll(/(?<=[a-z\d])(?=[A-Z])/gu, " ");
			const role = /^(.*[\p{L}\p{N}])[\s_-]+(?:id|uuid|key|fk)$/iu.exec(spelled)?.[1];
			return refersToRow(diagram, owner, field) &&
				role &&
				!entities.some((entity) => isNamedAs(role, entityPattern(entity)))
				? [{ name: role, role: oneOf(namePattern(role), ...agentNoun(role)), owner, field }]
				: [];
		}),
	);
}

/** The one relationship a foreign key draws, if the diagram makes that clear. */
function relationshipOf(
	{ relationships }: ErDiagram,
	owner: ErEntity,
	field: ErField,
): ErRelationship | undefined {
	const endingAt = (isEnd: (named: string | undefined) => boolean) =>
		relationships.filter(({ from, to }) =>
			[from, to].some((end) => {
				const { entity, field: named } = parseErEnd(end);
				return entity === owner.id && isEnd(named);
			}),
		);
	const drawn = endingAt(
		(named) => named !== undefined && erNameKey(named) === erNameKey(field.name),
	);
	if (drawn.length > 0) return drawn.length === 1 ? drawn[0] : undefined;
	const bare = endingAt((named) => named === undefined);
	const isOnlyKey = owner.fields.filter(({ fk }) => fk).length === 1;
	return isOnlyKey && bare.length === 1 ? bare[0] : undefined;
}

/** The end of a relationship within one table that holds the foreign key, if the call shows it. */
function selfReferringEnd(
	diagram: ErDiagram,
	{ from, to }: Pick<ErRelationship, "from" | "to">,
): "from" | "to" | undefined {
	const entity = entityAt(diagram, from);
	const [atFrom, atTo] = [from, to].map((end) => {
		const { field: named } = parseErEnd(end);
		return entity?.fields.find(
			({ name }) => named !== undefined && erNameKey(name) === erNameKey(named),
		);
	});
	if (atFrom === atTo) return undefined;
	const isKey = (field: ErField | undefined) => field?.fk === true;
	if (isKey(atFrom) !== isKey(atTo)) return isKey(atFrom) ? "from" : "to";
	if (atFrom?.pk && !atTo?.pk && !atFrom.fk) return "to";
	return atTo?.pk && !atFrom?.pk && !atTo.fk ? "from" : undefined;
}

const TYPE_WORD = String.raw`[\w-]+(?:\(\d+(?:\s*,\s*\d+)?\))?`;
const PLAIN_TYPE =
	"(?:text|string|varchar|integer|int|bigint|numeric|decimal|float|boolean|bool|uuid|date|datetime|timestamp|time|jsonb?)";
const TYPE_OF_KEY = new RegExp(
	String.raw`(?<=\b(?:keys?|pks?|fks?))(?:\s*,)?\s+(?:(?:of|with)\s+(?:(?:the|an?)\s+)?(?:data\s+)?type\s+${TYPE_WORD}|typed\s+(?:as\s+)?${TYPE_WORD}|of\s+${TYPE_WORD}\s+type)`,
	"giu",
);
const TYPE_BEFORE_KEY =
	/\b(?:bigint|smallint|serial|bigserial|varchar|char|numeric|number|decimal|guid|ulid)\s+(?=(?:(?:non[\s-]?unique|unique|nullable|required|mandatory|optional)\s+)*(?:primary|foreign)\s+keys?\b)/giu;

const SELF_RELATIONSHIP =
	/\b(?:self[\s-]?|self[\s-]referen(?:cing|tial)\s+|recursive\s+)(relationships?)\b/giu;

function sentencesIn(message: string, entity: string): string[] {
	const isName = new RegExp(String.raw`^(?:[\w.-]+|${entity})$`, "iu");
	return message
		.replaceAll(/["“]([^"“”\n]*)["”]/gu, (_quote, text: string) =>
			isName.test(text) ? text : "quoted",
		)
		.replaceAll(/[*`]/gu, "")
		.replaceAll(/[^\S\n]{2,}/gu, " ")
		.replaceAll(SELF_RELATIONSHIP, "$1")
		.replaceAll(TYPE_OF_KEY, "")
		.replaceAll(TYPE_BEFORE_KEY, "")
		.replaceAll(/^\s*(?:[-•]|\d+[.)])\s+/gmu, "")
		.split(/(?<=[.;!?])\s+|\n+/u)
		.map((sentence) => sentence.trim())
		.filter(Boolean);
}

/**
 * Whether a sentence is built only from table names, column names and words about keys. However it is
 * worded, it cannot state a cardinality, unless a table is the object, as in "Person has a Profile".
 */
function keySentenceTest(
	entityName: string,
	field: string,
	sharedColumn: string,
): (sentence: string) => boolean {
	const shared = new RegExp(sharedColumn, "iu");
	const columns = new RegExp(field, "giu");
	const owners = new RegExp(String.raw`(?<![\w.-])${entityName}['’]s?(?!\w)`, "giu");
	const tables = new RegExp(wholeName(entityName), "giu");
	return (sentence) => {
		// "Make author_id unique" is unclear when several tables have that column.
		if (UNIQUE.test(withNonunique(sentence)) && shared.test(sentence)) return false;
		const words = plainKeyWords(sentence)
			.replaceAll(owners, " @owner ")
			.replaceAll(columns, " @column ")
			.replaceAll(tables, " @table ")
			.replaceAll(/[,:;()]|[.!]+$/gu, " ")
			.toLowerCase()
			.trim()
			.split(/\s+/u);
		const known = /^(?:keep|leave|preserve|retain)$/u.test(words[0] ?? "")
			? KEEP_SENTENCE_WORDS
			: KEY_SENTENCE_WORDS;
		const text = words.join(" ");
		return (
			(/\b(?:keys?|pk|fk|uk|constraint|nonunique)\b/u.test(text) ||
				(text.includes("@column") && !/@table|@owner/u.test(text))) &&
			words.every((word) => word.startsWith("@") || known.has(word)) &&
			!(UNIQUE.test(text) && /\b(?:nonunique|together|composite|shared?|shares)\b/u.test(text)) &&
			(!/\b(?:remove|drop|delete)\b/u.test(text) || /\b(?:unique(?:ness)?|uk)\b/u.test(text)) &&
			(!/\badd\b/u.test(text) || /@column|\b(?:unique|uk)\b/u.test(text)) &&
			!/\b(?:has|have|is|are|as|use|uses|an?|its|their|only|sole|single|same|own|unique)(?: (?:the|both|each|every|all|also))* @table/u.test(
				text,
			)
		);
	};
}

/**
 * Whether a sentence only asks to leave things as they are. Its closed vocabulary has no counts, no
 * exceptions and no way to give one column a key.
 */
function preservationTest(
	entityName: string,
	field: string,
	label: string,
): (sentence: string) => boolean {
	const [tables, columns, labels] = [wholeName(entityName), field, label].map(
		(pattern) => new RegExp(pattern, "giu"),
	) as [RegExp, RegExp, RegExp];
	return (sentence) => {
		const text = sentence
			.replaceAll(columns, " @column ")
			.replaceAll(tables, " @table ")
			.replaceAll(labels, " @label ")
			.replaceAll(/[,:;()]|[.!]+$/gu, " ")
			.toLowerCase()
			.trim()
			.replaceAll(/\s+/gu, " ")
			.replaceAll(
				/\b(?:(?:nullable|required|(?:non[ -]?|not )unique) )+(?=@column|foreign|key)/gu,
				"",
			)
			.replaceAll(/\b(the @column(?:(?: and)? @column)*) foreign keys?\b/gu, "$1");
		const start = PRESERVE_START.exec(text)?.[0];
		if (start === undefined && !STAYS.test(text)) return false;
		if (/@column\b.*\b(?:primary|foreign|constraint|key)\b/u.test(text)) return false;
		const words = text.slice(start?.length ?? 0).trim();
		return words !== "" && words.split(" ").every((word) => PRESERVE_WORDS.has(word));
	};
}

/** The sentences Studio can read. They are whole: a word outside these forms makes one unreadable. */
function sentenceForms(diagram: ErDiagram) {
	const entityName = oneOf(...diagram.entities.map(entityPattern));
	const entity = wholeName(entityName);
	const fields = diagram.entities.flatMap((owner) => owner.fields.map(({ name }) => name));
	const field = wholeName(String.raw`(?:${entityName}\.)?${namePattern(...fields)}`);
	const bareColumn = (names: readonly string[]) =>
		names.length > 0
			? `${wholeName(namePattern(...names))}(?!\\s+(?:in|on|of)\\s+(?:the\\s+)?${entity})`
			: "(?!)";
	const isShared = (name: string) =>
		fields.filter((other) => erNameKey(other) === erNameKey(name)).length > 1;
	// A verb listed twice would double the matching time with every statement in a sentence.
	const ownVerbs = new Set(diagram.relationships.flatMap(({ label }) => labelVerb(label) ?? []));
	const roleVerbs = foreignKeyRoles(diagram).flatMap(({ name }) => {
		const isLabel = [...ownVerbs].some((verb) =>
			isNamedAs(`${doneBy(name)}`, verb.replace(/e?s\?$/u, "")),
		);
		return isLabel ? [] : (roleVerb(name) ?? []);
	});
	const labelVerbs = [...new Set([...ownVerbs, ...roleVerbs])];
	const verb =
		labelVerbs.length > 0
			? `(?:(?<verb>${VERB})|(?<labelVerb>${oneOf(...labelVerbs)})|(?:is|are)\\s+(?<passive>${oneOf(...labelVerbs.map((stem) => stem.replace(/s\?$/u, "e?d")))})\\s+by|(?<doing>${oneOf(...labelVerbs.map(participle))}))`
			: `(?<verb>${VERB})`;
	const adverbs = String.raw`(?:(?:still|now|also|always)\s+)?(?:(?:must|should|(?<may>can|may))\s+)?`;
	const via = String.raw`(?:\s+(?:via|through|using)\s+(?<via>${field}))?`;
	const roleNames = [...new Set(foreignKeyRoles(diagram).map(({ role }) => role))];
	const selfJoined = diagram.relationships.flatMap(({ from, to }) => {
		const owner = entityAt(diagram, from);
		return owner && owner === entityAt(diagram, to) ? [entityPattern(owner)] : [];
	});
	// "zero or many other Employees" and "zero or one parent Category".
	const object = oneOf(
		entity,
		...(selfJoined.length > 0
			? [String.raw`${WORD}\s+${wholeName(oneOf(...new Set(selfJoined)))}`]
			: []),
		...(diagram.relationships.length > 0 ? [String.raw`${WORD}ing\s+${entity}`] : []),
		...(roleNames.length > 0 ? [wholeName(oneOf(...roleNames))] : []),
	);
	const statement = String.raw`(?:each|every|any|an?)\s+(?<subject>${entity})\s+${adverbs}${verb}\s+(?:(?<one>${EXACTLY_ONE})|(?<optional>${ZERO_OR_ONE})|(?<oneOrMany>${ONE_OR_MANY})|(?<zeroOrMany>${ZERO_OR_MANY})|many)\s+(?<object>${object})${via}(?:\s+as\s+(?:(?:an?|the|its|their)\s+)?(?<actingAs>${WORD}))?`;
	const mark = String.raw`(?:${CIRCLE_AND_BAR}|${ZERO_OR_ONE}|(?<one>${SINGLE_BAR}|${EXACTLY_ONE}))\s+(?:at|on)\s+(?:the\s+)?(?<entity>${entity})(?:\s+(?:end|side))?`;
	const counted = String.raw`${oneOf(EXACTLY_ONE, ZERO_OR_ONE, ONE_OR_MANY, ZERO_OR_MANY)}\s+${object}`;
	const perCount = String.raw`(?:there (?:is|are|must be|should be)\s+)?(?<counted>${oneOf(EXACTLY_ONE, ZERO_OR_ONE, ONE_OR_MANY, ZERO_OR_MANY, "many")}\s+${object})\s+(?:per|for\s+(?:each|every))\s+(?<subject>${entity})`;
	const addedColumn = String.raw`(?<![\w.-])(?<entity>${entityName})\.(?<name>${WORD})(?: of type (?<type>${WORD}))?`;
	const addField = String.raw`add (?:an?|the) (?:(?<before>${WORD}) (?:field|column)|(?:field|column) (?:(?:named|called) )?(?<after>${WORD}))(?: of type (?<type>${WORD}))? to (?<entity>${entity})`;
	const foreignKeys = diagram.entities.flatMap((owner) =>
		owner.fields.filter((column) => refersToRow(diagram, owner, column)).map(({ name }) => name),
	);
	const keyColumns = diagram.entities.flatMap(({ fields: columns }) =>
		columns.filter(({ pk, fk }) => pk || fk).map(({ name }) => name),
	);
	// Removing a foreign key takes its relationship along, with whatever was said about it.
	const plainWord =
		foreignKeys.length > 0 ? String.raw`(?!${namePattern(...foreignKeys)}(?![\w-]))${WORD}` : WORD;
	const removedColumn = String.raw`(?<![\w.-])(?<entity>${entityName})\.(?<name>${plainWord})`;
	const column = wholeName(
		String.raw`(?:(?<owner>${entityName})\.(?<named>${namePattern(...fields)})|(?<bare>${namePattern(...fields)}) (?:in|on|of) (?:the )?(?<table>${entityName}))`,
	);
	const unnamed = (form: string) => form.replaceAll(/\?<\w+>/gu, "?:");
	const addColumns = `add (?:the (?:fields|columns) )?(?<columns>${listOf(unnamed(addedColumn))})`;
	const removeColumns = `(?:remove|drop|delete) (?:just |only )?(?:the )?(?:(?:fields?|columns?) )?(?<columns>${listOf(unnamed(removedColumn))})`;
	const anyColumn = oneOf(unnamed(column), field);
	const removeUnique = `(?:remove|drop|delete) (?:just |only )?(?:the )?${UNIQUE_KEY} (?:from|on|of) (?:the )?${unnamed(column)}`;
	const keptUnique = oneOf(
		`(?:(?:unique )?constraints?|unique (?:constraint|key|flag|marker|index|keys)|uk|uniqueness)(?: (?:on|of|for) (?:the )?${anyColumn})?`,
		`${anyColumn} unique`,
	);
	const override =
		"(?:for this (?:drawing|diagram)(?: only)?,? )?(?:(?:explicitly )?(?:override|ignore) the (?:prose|sentences|wording)(?: above)?(?::|,? and) )?";

	const labels = diagram.relationships.flatMap(({ label }) => (label ? [label] : []));
	const label = labels.length > 0 ? wholeName(namePattern(...labels)) : "(?!)";
	// "Keep Person optional" sets an end, also when a relationship is labelled "optional".
	const clearLabels = labels.filter((name) => !MARK_WORD.test(name));
	const article = "(?:(?:an?|the|one) )?";
	const diagramNoun = String.raw`(?:er diagram|erd|entity[\s-]relationship diagram|(?:database )?schema|diagram)`;
	const directionEnd = `(?:the )?(?:${field}|${entity})(?: (?:table|entity|side|end|foreign key))?`;
	const direction = String.raw`(?:from|as) (?<start>${directionEnd}) (?:to|-+>|→) (?<finish>${directionEnd})(?:,? (?:and )?not (?:the other way (?:a?round)|the reverse|vice versa))?`;
	const labeled = `(?: (?:labell?ed|called|named) ${WORD})?`;
	const relationship = `relationship${labeled}(?: (?:from|between) ${entity} (?:to|and) ${entity}${labeled})?`;
	const markers = String.raw`(?:${MARKER}\s*){1,4}`;
	const reference = String.raw`(?:\s+(?:to|referencing)\s+(?:${field}|${entity}))?`;
	const keepForeignKey = `${KEEPING} (?:it|${anyColumn}) (?:as )?(?:(?:an?|the) )?(?:(?:unique|non-?unique|nullable|required|optional)(?:,? and)? (?:an? )?)*(?:foreign key|fk)${reference}`;
	const roles = String.raw`${MARKER}(?:\s+(?:and ${article})?${MARKER})*`;
	const listedColumn = String.raw`${article}${field}(?:\s+\(?${markers}\)?${reference}|\s+as ${ITS} ${roles}${reference})?`;
	const linked = (link: string) =>
		oneOf(
			`${column} ${link} (?:both )?${ITS} (?<marks>${roles})${reference}`,
			String.raw`(?<held>${field}) ${link} (?:both )?(?<holder>${entityName})['’]s? (?:(?:sole|only|single) )?(?<heldMarks>${roles})${reference}`,
		);
	const listedEntity = String.raw`${entity}(?:\s*\(${listOf(String.raw`${field}(?:\s+${markers})?`)}\))?`;
	const entities = `(?:(?:exactly|only|just) )?(?:(?:the|an?|one|two|three|four|five|single) )*(?:(?:entity|entities|tables?)[,:]? )?${listOf(listedEntity)}`;
	const draw = `(?:draw|create|make|build|sketch|show) (?:me )?${oneOf(
		`${article}${diagramNoun}(?: (?:of|for|with|showing) ${oneOf(`${article}${relationship}`, entities)})?`,
		`${article}${relationship}`,
		entities,
	)}(?: with these cardinalities)?`;
	const line = oneOf(
		"(?:it|this|that)",
		SEVERAL_LINES,
		`(?:the|this|that|an?|one) (?:${WORD} )?(?:relationship|link|line|arrow|connection)${labeled}`,
		`(?:the )?${label}(?: (?:relationship|link|line))?`,
	);
	const directions = `${oneOf(
		`(?:represent|draw|show|model|depict|${KEEP}) ${line}(?: (?:as )?${DIRECTED})?`,
		`${line} (?:goes|runs|points|(?:(?:must|should) )?(?:go|run|point|be ${DIRECTED})|is ${DIRECTED})`,
		`(?:make|have) ${line} (?:go|run|point)`,
		`(?:change|set|make|${KEEPING}) (?:the |its )?(?:(?:relationship|${label}) )?direction(?: of ${line})?(?: to| as)?(?: (?:be|go|run))?`,
		`(?:label|name|call) (?:it|(?:the|this|that) (?:relationship|link)) (?:as )?${WORD},?(?: ${DIRECTED})?`,
		`add ${article}(?:new )?relationship${labeled}(?:,? (?:as )?${DIRECTED})?`,
		DIRECTED,
	)} ${unnamed(direction)}${labeled}`;
	const endCount = (which: "first" | "second") =>
		String.raw`(?:(?:an?|the|its) )?(?<${which}End>from|to)[\s-]?(?:(?:end|side)[\s-])?cardinality(?::| (?:of|is|as|=))? (?<${which}Count>${ANY_COUNT})`;
	const directedCounts = `(?:(?:represent|draw|show|model|depict|change|update|set|make|add|${KEEPING}) (?:(?:just|only) )?)?${oneOf(
		"(?:it|this|that)",
		`(?:the )?(?<link>${label})(?: (?:relationship|link|line))?`,
		`(?:the|this|that|an?|one) (?:relationship|link|line|arrow|connection)(?: (?:labell?ed|called|named) (?<calledBefore>${WORD}))?`,
	)}(?: (?:as )?${DIRECTED})? ${direction}(?: (?:labell?ed|called|named) (?<calledAfter>${WORD}))?,? (?:with|having|using) ${endCount("first")}(?:(?:,? and|,)(?: with)? ${endCount("second")})?(?:(?:,? (?:and|but|while)|[,;]) (?<rest>.+?))?`;
	const linkedAs = "(?::| so(?: that)?| as| at| to| with)?";
	const named = `(?:(?:add|change|update|make|set|fix|${KEEP}) (?:just |only )?(?:the )?|add (?:an?|the) (?:new )?relationship (?:labell?ed|called|named) )(?<link>${label})(?: relationship)?(?: back)?${linkedAs}`;
	const keepLead = oneOf(
		`${KEEP} (?:just |only )?(?:the )?${label}(?: relationship)?(?: ${unnamed(direction)})?,?${linkedAs}`,
		`${KEEP}(?: (?:it|(?:the|both) (?:relationship|cardinalities))${linkedAs})?`,
	);
	const lead = oneOf(
		unnamed(named),
		`(?:change|update|make|set|fix) (?:only )?(?:it|this|the (?:${WORD} )?(?:relationship|diagram)) so(?: that)?`,
		"(?:change|update|make|set|fix) (?:it|this|the relationship) (?:to|as|at)",
		"(?:change|update|set|fix) (?:both|all|the|these) relationships(?: so(?: that)?)?",
		"make sure(?: that)?",
		"ensure(?: that)?",
		`${draw} (?:where|with|so that)`,
		HEADING,
	);
	const listedLabel = String.raw`(?<=(?:,|\b(?:keep|leave|preserve|retain|and))\s+)${label}(?=\s*(?:$|[,.;!]|(?:and|unchanged|the\s+same|as)\b))`;
	const included = `including (?:the )?${listOf(String.raw`(?:${entityName}\.${WORD}|${wholeName(namePattern(...fields))})`)}`;
	const kept = `(?:${included}|both|all|two|three|four|five|every|everything|else|other|the|rest|its|their|and|of|or|existing|(?:foreign|primary) keys?|${keptUnique}|diagram|label|relationship|(?:entity |field )?names|${WORD} label|${label} relationship|${listedLabel}|${PARTS}|${entity})`;
	const keptThings = `${kept}(?:,? (?:as well as )?${kept}){0,12}`;
	const unchanged = `(?: (?:unchanged|the same|as (?:is|they are))(?:(?:,? as well as|,(?: and)?) ${keptThings})?)?`;
	const renamed = String.raw`(?!${entity})${WORD}`;
	const keepRequests = [
		`(?:(?:do not|don't) ${EDIT}(?:(?:,? or|,) ${EDIT}){0,4} (?:any )?|add no )(?:(?:other|more|extra|new|additional|further) )?${PARTS}(?:(?:,? (?:or|and)|,) ${PARTS})*`,
		String.raw`(?:keep|leave|preserve|retain) ${keptThings}${unchanged}`,
		keepForeignKey,
		`(?:do not|don't) change ${keptThings}`,
		`(?:do not|don't) (?:swap|change|move) the (?:visual )?(?:marker positions|markers|${PARTS})`,
	];
	const requests = [
		draw,
		`(?:each|${listOf(entity)}(?: each)?) ha(?:s|ve) (?:(?:the )?(?:fields|columns) )?${listOf(listedColumn)}`,
		unnamed(linked("(?:is|must be|should be)")),
		`(?:keep|leave|preserve|retain) ${unnamed(linked("as"))}`,
		`${unnamed(column)} (?:is|must be|should be) (?:an? )?unique(?: (?:foreign key|fk)${reference})?`,
		...keepRequests,
		`(?:rename|relabel) (?:just |only )?${oneOf(`(?:the )?(?:${WORD} )?(?:label|relationship|title)`, `the ${WORD} (?:field|column)`, renamed)}(?: from ${renamed})?(?: to ${renamed})?(?: too)?`,
		`(?:change|set) (?:just |only )?the (?:${WORD} )?(?:label|title)(?: from ${renamed})? to ${renamed}`,
		`change the type of ${renamed} to ${WORD}`,
		`(?:remove|drop|delete) the ${plainWord} (?:field|column) from ${entity}`,
		unnamed(removeColumns),
		unnamed(addField),
		`add (?:the (?:fields|columns) )?${listOf(`${unnamed(addedColumn)}(?: as (?:an? )?${PLAIN_TYPE}(?: (?:field|column))?)?`)}`,
		removeUnique,
		`add (?:an?|the) ${UNIQUE_KEY} (?:to|on) (?:the )?${unnamed(column)}`,
		`(?:label|name|call) (?:it|the relationships?|(?:this|that) (?:relationship|link)) (?:as )?(?:${listOf(label)}(?:,? respectively)?|${renamed})`,
		directions,
		`add ${article}(?:new )?relationship (?:labell?ed|called|named) ${WORD}`,
		`add (?:an?|the) ${entity} (?:entity|table)`,
		`${HEADING}:?`,
	];
	const statements = String.raw`${unnamed(statement)}(?:(?:\s*,\s*|\s+)(?:(?:and|but|while|whereas) )?${unnamed(statement)})*`;
	const whole = (form: string, ending: string) =>
		new RegExp(`^${POLITE}${spaced(form)}${ending}$`, "iu");
	const several = (forms: readonly string[]) =>
		String.raw`${oneOf(...forms)}(?:,? (?:and|then) ${oneOf(...forms)})*`;
	return {
		entity,
		isAboutKeys: keySentenceTest(entityName, field, bareColumn(fields.filter(isShared))),
		isPreserving: preservationTest(
			entityName,
			field,
			clearLabels.length > 0 ? wholeName(namePattern(...clearLabels)) : "(?!)",
		),
		ownColumn: new RegExp(bareColumn(fields.filter((name) => !isShared(name))), "giu"),
		table: new RegExp(entity, "giu"),
		namesPart: new RegExp(
			oneOf(
				entity,
				label,
				...(keyColumns.length > 0 ? [wholeName(namePattern(...keyColumns))] : []),
			),
			"iu",
		),
		clauseStart: new RegExp(
			spaced(
				String.raw`(?:,\s*)?\b(?:and|but|while|whereas) (?=${unnamed(column)} (?:is|are|must|should)\b)|(?=\b(?:keep|leave|preserve|retain)\b)`,
			),
			"iu",
		),
		startsRequestOrColumn: new RegExp(
			spaced(
				String.raw`^${POLITE}(?:$|(?:and )?(?:add|change|update|set|label|rename|keep|leave|preserve|retain)\b|${unnamed(column)} (?:is|are|must|should)\b)`,
			),
			"iu",
		),
		diagram,
		placed: new Map<string, ReturnType<typeof placeStatement>>(),
		namedLink: new RegExp(spaced(`^${POLITE}${named}`), "iu"),
		labelsPrevious: whole(
			`(?:label|name|call) (?:it|(?:this|that) (?:relationship|link)) (?:as )?(?<link>${label})(?:,? (?:and )?(?:(?:represent|draw|show|model|depict) it )?(?:(?:as )?${DIRECTED} )?${unnamed(direction)})?`,
			"[.;!]*",
		),
		direction: new RegExp(
			spaced(String.raw`(?<![\w-]|\b(?:keys?|fks?|references?|constraints?) )${direction}`),
			"giu",
		),
		request: whole(several(requests), "[.;!?]*"),
		keepRequest: whole(several(keepRequests), "[.;!]*"),
		statements: whole(`(?:${lead}:? )?${statements}`, "[.;!]*"),
		// "zero or one Order per Customer and Product" may count per pair, not keep Product.
		keptStatements: whole(
			`${keepLead} ${statements}(?:(?:, (?:and )?| and (?!${entity}))${keptThings}${unchanged})?`,
			"[.;!]*",
		),
		directedCounts: whole(directedCounts, "[.;!]*"),
		perCount: new RegExp(spaced(perCount), "giu"),
		associated: new RegExp(
			spaced(
				`(?<subject>(?:each|every) ${entity}) (?:(?:is )?(?:associated|linked|connected|related) )?with (?=${oneOf(EXACTLY_ONE, ZERO_OR_ONE, ONE_OR_MANY, ZERO_OR_MANY)} )`,
			),
			"giu",
		),
		markedPair: whole(
			`${override}(?:(?:keep|change|set|put|draw|show) )?(?:the (?:exact )?(?:marker positions|markers|cardinalities)(?::| to)? )?${unnamed(mark)}(?:,(?: and)?| and) ${unnamed(mark)}`,
			"[.;!]*",
		),
		mark: new RegExp(mark, "giu"),
		prefersMarks: whole(
			oneOf(
				"(?:use|keep) (?:these|the) (?:(?:exact|visual) )*markers(?: exactly as (?:shown|written|i wrote them))?,? (?:even if they conflict with|regardless of) the (?:prose|sentences|wording)",
				"the markers override (?:everything else|the prose|the sentences|the wording)",
			),
			"[.;!]*",
		),
		addedField: new RegExp(
			spaced(String.raw`(?<=^${POLITE}|\b(?:and|then|also) )${addField}(?=[\s.,;!]|$)`),
			"giu",
		),
		addedColumns: new RegExp(
			spaced(String.raw`(?<=^${POLITE}|\b(?:and|then|also) )${addColumns}(?=[\s.,;!]|$)`),
			"giu",
		),
		addedColumn: new RegExp(spaced(addedColumn), "giu"),
		removedColumns: new RegExp(
			spaced(String.raw`(?<=^${POLITE}|\b(?:and|then|also) )${removeColumns}(?=[\s.,;!]|$)`),
			"giu",
		),
		removedColumn: new RegExp(removedColumn, "giu"),
		compound: new RegExp(
			String.raw`(?<subjects>${listOf(String.raw`(?:each|every)\s+${entity}`)})\s+(?<verb>${unnamed(`${adverbs}${verb}`)})\s+(?<objects>${listOf(counted)})`,
			"giu",
		),
		subject: new RegExp(String.raw`(?:each|every)\s+${entity}`, "giu"),
		sharedSubject: new RegExp(
			String.raw`(?<stated>${statement})(?<and>(?:\s*,)?\s+and\s+)(?=${unnamed(`${adverbs}${verb}`)}\s+${oneOf(EXACTLY_ONE, ZERO_OR_ONE, ONE_OR_MANY, ZERO_OR_MANY)}\s)`,
			"giu",
		),
		counted: new RegExp(counted, "giu"),
		column: new RegExp(spaced(column), "giu"),
		referencedColumn: new RegExp(
			spaced(String.raw`(?<=\b(?:foreign keys?|fks?))\s+(?:to|referencing) (?:${field}|${entity})`),
			"giu",
		),
		columnOwners: new RegExp(
			spaced(
				String.raw`(?:(?<entities>${listOf(entity)})(?: each)?|\beach) ha(?:s|ve)\b|(?<listed>${entity})\s*\(`,
			),
			"giu",
		),
		columnMarkers: new RegExp(
			spaced(
				String.raw`(?<column>${field})(?:\s+\(?(?<short>${markers})\)?${reference}|\s+as ${ITS} (?<long>${roles})${reference})`,
			),
			"giu",
		),
		columnRoles: new RegExp(spaced(linked("(?:is|must be|should be|as)")), "giu"),
		keptNonunique: new RegExp(
			spaced(
				`\\bnonunique (?:(?:nullable|required) )*${field}(?:(?:(?:,(?: and)?| and) ${field})+(?= foreign keys\\b))?`,
			),
			"giu",
		),
		keepsForeignKey: new RegExp(spaced(String.raw`\b${keepForeignKey}`), "iu"),
		statement: new RegExp(
			String.raw`${statement}(?=\s*(?:$|[,.;!]|(?:and|but|while|whereas)\b))`,
			"giu",
		),
	};
}

interface Statement {
	/** The relationship the words single out, which tables joined more than once need. */
	readonly link?: ErRelationship | undefined;
	readonly subject: string;
	readonly object: string;
	readonly cardinality: ErCardinality;
	readonly marked: boolean;
	/** Between rows of one table, whether the counted rows hold the foreign key or are referred to. */
	readonly counts?: SelfRow | undefined;
}

type SelfRow = "holding" | "referred";

/** Writes "zero or one B per A" as "each A has zero or one B". */
const eachCounted = (sentence: string, forms: ReturnType<typeof sentenceForms>) =>
	sentence.replaceAll(forms.perCount, "each $<subject> has $<counted>");

const LEAVES_SUBJECT_OUT = /\band\s+(?!each\b|every\b|any\b|an?\b)/iu;
/** Writes "each A has one B and owns one C" with "each A" before both. */
const eachSubject = (sentence: string, forms: ReturnType<typeof sentenceForms>) =>
	LEAVES_SUBJECT_OUT.test(sentence)
		? sentence.replaceAll(forms.sharedSubject, "$<stated>$<and>each $<subject> ")
		: sentence;

/** Writes "each A and each B has one C and one D" out as one statement for each pair. */
const separateStatements = (sentence: string, forms: ReturnType<typeof sentenceForms>) =>
	eachSubject(
		eachCounted(sentence, forms).replaceAll(forms.associated, "$<subject> has "),
		forms,
	).replaceAll(forms.compound, (whole) => {
		const {
			subjects = "",
			verb = "",
			objects = "",
		} = [...whole.matchAll(forms.compound)][0]?.groups ?? {};
		return (subjects.match(forms.subject) ?? [])
			.flatMap((subject) =>
				(objects.match(forms.counted) ?? []).map((object) => `${subject} ${verb} ${object}`),
			)
			.join(" and ");
	});

/** The cardinalities one sentence states, or undefined when any of it cannot be read. */
function statementsIn(
	sentence: string,
	forms: ReturnType<typeof sentenceForms>,
): readonly Statement[] | undefined {
	if (sentence.length > MAX_SENTENCE_LENGTH) return undefined;
	if (forms.isPreserving(sentence)) return [];
	if (THAT_RELATIONSHIP.test(sentence)) {
		const statements = statementsIn(sentence.replace(THAT_RELATIONSHIP, ""), forms);
		const [link, ...others] = new Set(linksDirected(sentence, forms).map((line) => line.link));
		if (!link || others.length > 0) return undefined;
		return statements && linkedTo(link, statements, forms.diagram);
	}
	return (
		statementsInWhole(sentence, forms) ??
		requestAfterStatements(sentence, forms)?.statements ??
		countsIntroduced(sentence, forms)?.statements
	);
}

const INTRODUCES_COUNTS =
	/(?::|,?\s+(?:where|with|so(?:\s+that)?|such\s+that))\s+(?=(?:each|every)\s)/iu;
/** What "Add a relationship labeled A from B.c to D.e: each ..." states about that relationship. */
function countsIntroduced(sentence: string, forms: ReturnType<typeof sentenceForms>) {
	const start = INTRODUCES_COUNTS.exec(sentence);
	if (!start) return undefined;
	const introduction = sentence.slice(0, start.index);
	const label = /\b(?:labell?ed|called|named)\s+([\w-]+)/iu.exec(introduction)?.[1];
	const labelled = forms.diagram.relationships.filter(
		(link) => label && link.label && isNamedAs(label, namePattern(link.label)),
	);
	const directed = [...new Set(linksDirected(introduction, forms).map((line) => line.link))];
	const [link, ...others] = introduction.search(forms.direction) < 0 ? labelled : directed;
	if (!link || others.length > 0 || (label && !labelled.includes(link))) return undefined;
	if (statementsIn(introduction, forms)?.length !== 0) return undefined;
	const counts = statementsInWhole(sentence.slice(start.index + start[0].length), forms);
	const statements = counts?.length ? linkedTo(link, counts, forms.diagram) : undefined;
	return statements && { introduction, statements };
}

/** What a sentence such as "Change A so ..., without making b unique" states and then asks for. */
function requestAfterStatements(written: string, forms: ReturnType<typeof sentenceForms>) {
	const sentence = written.replace(/^(?:(?:also|please|now|then|and),?\s+)+/iu, "");
	const tail = REQUEST_TAIL.exec(sentence);
	if (!tail || tail.index === 0 || sentence.includes("?")) return undefined;
	const first = sentence.slice(0, tail.index);
	const statements = statementsInWhole(first, forms);
	// "Should A.b" is only words about keys, so it says nothing by itself.
	const isWhole =
		statements?.length !== 0 ||
		forms.request.test(first) ||
		MENTIONS_UNIQUE.test(first) ||
		/^(?:make|mark|set|add)\s/iu.test(first);
	if (!isWhole || !statements) return undefined;
	const request = sentence.slice(tail.index + tail[0].length);
	const after = statementsIn(request, forms);
	const [link] = statements.map((statement) => statement.link);
	// Counts on both sides of a request may be about different things.
	return after &&
		(statements.length === 0 ||
			after.length === 0 ||
			(link && [...statements, ...after].every((statement) => statement.link === link)))
		? { statements: [...statements, ...after], first, request }
		: undefined;
}

/** What "Represent A from B.c to D.e with from cardinality ... and to cardinality ..." states. */
function directedCountsIn(
	sentence: string,
	forms: ReturnType<typeof sentenceForms>,
): readonly Statement[] | undefined {
	if (!/cardinality/iu.test(sentence)) return undefined;
	const groups = forms.directedCounts.exec(sentence)?.groups;
	if (!groups) return undefined;
	const { diagram } = forms;
	const { start = "", finish = "", firstEnd, firstCount, secondEnd, secondCount, rest } = groups;
	if (firstEnd?.toLowerCase() === secondEnd?.toLowerCase()) return undefined;
	const names = [groups["link"], groups["calledBefore"], groups["calledAfter"]].filter(
		(name) => name !== undefined,
	);
	const found = diagram.relationships.flatMap((link) => {
		const runs = (from: string, to: string) =>
			isEndNamed(diagram, from, start) && isEndNamed(diagram, to, finish);
		const isForward = runs(link.from, link.to);
		const hasNames = names.every((name) => link.label && isNamedAs(name, namePattern(link.label)));
		return hasNames && isForward !== runs(link.to, link.from) ? [{ link, isForward }] : [];
	});
	const [match, ...others] = found;
	if (!match || others.length > 0) return undefined;
	const { link, isForward } = match;
	const isOneTable = entityAt(diagram, link.from) === entityAt(diagram, link.to);
	const holdingEnd = isOneTable ? selfReferringEnd(diagram, link) : undefined;
	if (isOneTable && !holdingEnd) return undefined;
	const counts = [
		{ named: firstEnd, count: firstCount },
		{ named: secondEnd, count: secondCount },
	].flatMap(({ named, count }): Statement[] => {
		if (!named || !count) return [];
		const [end, other] =
			(named.toLowerCase() === "from") === isForward
				? (["from", "to"] as const)
				: (["to", "from"] as const);
		return [
			{
				link,
				subject: parseErEnd(link[other]).entity,
				object: parseErEnd(link[end]).entity,
				cardinality: countNamed(count),
				marked: false,
				counts: holdingEnd && (end === holdingEnd ? "holding" : "referred"),
			},
		];
	});
	if (rest === undefined || forms.isPreserving(rest) || forms.keepRequest.test(rest)) return counts;
	const more = directedCountsIn(rest, forms);
	return more && [...counts, ...more];
}

function statementsInWhole(
	written: string,
	forms: ReturnType<typeof sentenceForms>,
): readonly Statement[] | undefined {
	const directed = directedCountsIn(written, forms);
	if (directed) return directed;
	const sentence = separateStatements(written, forms);
	if (forms.markedPair.test(sentence)) {
		const [first, second] = [...sentence.matchAll(forms.mark)].map(({ groups }) => ({
			entity: groups?.["entity"] ?? "",
			cardinality: groups?.["one"] ? ("one" as const) : ("zero-or-one" as const),
		}));
		if (!first || !second || erNameKey(first.entity) === erNameKey(second.entity)) return undefined;
		return [
			{
				subject: second.entity,
				object: first.entity,
				cardinality: first.cardinality,
				marked: true,
			},
			{
				subject: first.entity,
				object: second.entity,
				cardinality: second.cardinality,
				marked: true,
			},
		];
	}
	if (!forms.statements.test(sentence) && !forms.keptStatements.test(sentence))
		return forms.request.test(sentence) || forms.isAboutKeys(sentence) ? [] : undefined;
	const { diagram } = forms;
	const label = forms.namedLink.exec(sentence)?.groups?.["link"];
	const statements = [...sentence.matchAll(forms.statement)].map(({ groups = {} }) => {
		const { may, one, optional, oneOrMany, zeroOrMany } = groups;
		const cardinality = one
			? "one"
			: optional
				? "zero-or-one"
				: oneOrMany
					? "one-or-many"
					: zeroOrMany
						? "zero-or-many"
						: "many";
		const words = [
			groups["subject"],
			groups["object"],
			groups["labelVerb"],
			groups["passive"],
			groups["doing"],
			groups["verb"],
			groups["via"],
			groups["actingAs"],
		].join("|");
		if (!forms.placed.has(words)) forms.placed.set(words, placeStatement(groups, diagram));
		const placed = forms.placed.get(words);
		// "may have exactly one" can mean either.
		const isClear =
			placed &&
			!(may && (one || oneOrMany)) &&
			(!groups["actingAs"] || placed.link || label !== undefined);
		return isClear ? ({ ...placed, cardinality, marked: false } as const) : undefined;
	});
	const placed = statements.filter((statement) => statement !== undefined);
	if (placed.length < statements.length) return undefined;
	return label === undefined ? withSharedLink(placed) : linkedByLabel(placed, label, diagram);
}

const joins = (diagram: ErDiagram, { from, to }: ErRelationship, names: readonly string[]) =>
	[from, to].every((end) => {
		const entity = entityAt(diagram, end);
		return entity && names.some((name) => isNamedAs(name, entityPattern(entity)));
	});

/** The counted name without a word before it, as in "other Employees" or "parent Category". */
function countedRows(object: string, subject: string, diagram: ErDiagram) {
	const owner = diagram.entities.find((entity) => isNamedAs(subject, entityPattern(entity)));
	const isOwner = (name: string) => owner !== undefined && isNamedAs(name, entityPattern(owner));
	if (isOwner(object) || !/\s/u.test(object))
		return { written: object, isOneTable: isOwner(object) };
	const [, word = "", rest = ""] = /^(\S+)\s+(.+)$/su.exec(object) ?? [];
	if (!isOwner(rest)) return { written: object, isOneTable: false };
	const isRole = foreignKeyRoles(diagram).some(
		(key) => key.owner === owner && isNamedAs(word, key.role),
	);
	return { written: isRole ? word : rest, isOneTable: !isRole };
}

/** Which rows "each A manages one A" counts, as far as its verb tells: a manager_id is the manager's. */
function rowsMeant(
	{ verb, labelVerb, doing, passive, via }: Readonly<Record<string, string | undefined>>,
	diagram: ErDiagram,
): SelfRow | undefined {
	const active = labelVerb?.replace(/s$/iu, "") ?? doing?.replace(/ing$/iu, "");
	const done = active ?? passive?.replace(/e?d$/iu, "");
	const isRole =
		done !== undefined &&
		foreignKeyRoles(diagram).some(({ name }) => stemOf(name) === stemOf(done));
	if (isRole) return active === undefined ? "referred" : "holding";
	const refers =
		verb !== undefined &&
		(/^(?:belong|reference)/iu.test(verb) || (via !== undefined && /^ha(?:s|ve)/iu.test(verb)));
	return refers ? "referred" : undefined;
}

/** The tables and the relationship of one statement, or undefined when its words disagree. */
function placeStatement(
	groups: Readonly<Record<string, string | undefined>>,
	diagram: ErDiagram,
): Pick<Statement, "subject" | "object" | "link" | "counts"> | undefined {
	const { subject = "", passive, via, actingAs } = groups;
	const verb = groups["labelVerb"] ?? groups["doing"] ?? passive;
	const isEntity = (name: string) =>
		diagram.entities.some((entity) => isNamedAs(name, entityPattern(entity)));
	const [, doer, done = ""] = /^(\S+ing)\s+(.+)$/isu.exec(groups["object"] ?? "") ?? [];
	const isDoer =
		doer !== undefined &&
		isEntity(done) &&
		!isEntity(groups["object"] ?? "") &&
		!isNamedAs(done, namePattern(subject));
	const { written, isOneTable } = countedRows(
		isDoer ? done : (groups["object"] ?? ""),
		subject,
		diagram,
	);
	let counts: SelfRow | undefined;
	const links: ErRelationship[] = [];
	let object = written;
	if (!isEntity(written)) {
		const roles = foreignKeyRoles(diagram).filter(
			({ role, owner }) => isNamedAs(written, role) && isNamedAs(subject, entityPattern(owner)),
		);
		const [key] = roles;
		const link =
			key && roles.length === 1 ? relationshipOf(diagram, key.owner, key.field) : undefined;
		const other =
			link && [link.from, link.to].find((end) => parseErEnd(end).entity !== key?.owner.id);
		const isSelf = link && entityAt(diagram, link.from) === entityAt(diagram, link.to);
		if (!link || (!other && !isSelf)) return undefined;
		if (isSelf) counts = "referred";
		object = other ? parseErEnd(other).entity : subject;
		links.push(link);
	}
	if (via !== undefined) {
		const [column = "", table] = via.split(".").toReversed();
		const owners = table === undefined ? [subject, object] : [table];
		const drawn = diagram.entities
			.filter((entity) => owners.some((name) => isNamedAs(name, entityPattern(entity))))
			.flatMap((owner) =>
				owner.fields
					.filter(
						(field) =>
							refersToRow(diagram, owner, field) && isNamedAs(column, namePattern(field.name)),
					)
					.map((field) => relationshipOf(diagram, owner, field)),
			);
		const [link] = drawn;
		if (!link || drawn.length > 1) return undefined;
		links.push(link);
	}
	if (verb !== undefined) {
		const joined = diagram.relationships.filter((link) => joins(diagram, link, [subject, object]));
		const named = joined.filter(({ label }) => isNamedAs(verb, formsOfVerb(labelVerb(label))));
		const keys = foreignKeyRoles(diagram).filter(({ name }) =>
			isNamedAs(verb, formsOfVerb(roleVerb(name))),
		);
		const labelled =
			named.length > 0
				? named
				: joined.filter((link) =>
						keys.some(({ owner, field }) => relationshipOf(diagram, owner, field) === link),
					);
		if (labelled.length === 0) return undefined;
		if (labelled.length === 1) links.push(...labelled);
	}
	const part = actingAs ?? (isDoer ? doer : undefined);
	if (part !== undefined) {
		// "Each Employee has many Employees as manager" can count either rows.
		if (isOneTable) return undefined;
		const keys = foreignKeyRoles(diagram);
		const played = diagram.relationships.filter(
			(relationship) =>
				joins(diagram, relationship, [subject, object]) &&
				(rootOf(relationship.label ?? "") === rootOf(part) ||
					keys.some(
						({ name, owner, field }) =>
							rootOf(name) === rootOf(part) &&
							relationshipOf(diagram, owner, field) === relationship,
					)),
		);
		if (played.length > 1 || (isDoer && played.length === 0)) return undefined;
		links.push(...played);
	}
	if (isOneTable && counts === undefined) counts = rowsMeant(groups, diagram);
	const [link] = links;
	if (!link) return { subject, object, counts };
	const agree = links.every((other) => other === link) && joins(diagram, link, [subject, object]);
	return agree ? { subject, object, link, counts } : undefined;
}

/** Lets two statements about both directions between two tables share the link one of them names. */
function withSharedLink(statements: readonly Statement[]): readonly Statement[] {
	const [first, second] = statements;
	const link = first?.link ?? second?.link;
	const isBothDirections =
		statements.length === 2 &&
		first &&
		second &&
		!isNamedAs(first.subject, namePattern(second.subject));
	return link &&
		isBothDirections &&
		statements.every((statement) => (statement.link ?? link) === link)
		? statements.map((statement) => ({ ...statement, link }))
		: statements;
}

/** The statements as being about the relationship with a label, or undefined when they are not. */
function linkedByLabel(
	statements: readonly Statement[],
	label: string,
	diagram: ErDiagram,
): readonly Statement[] | undefined {
	const labelled = diagram.relationships.filter(
		(relationship) => relationship.label && isNamedAs(label, namePattern(relationship.label)),
	);
	const [link] = labelled;
	return !link || labelled.length > 1 ? statements : linkedTo(link, statements, diagram);
}

function linkedTo(
	link: ErRelationship,
	statements: readonly Statement[],
	diagram: ErDiagram,
): readonly Statement[] | undefined {
	const areAbout = statements.every(
		(statement) =>
			(statement.link ?? link) === link &&
			joins(diagram, link, [statement.subject, statement.object]),
	);
	return areAbout ? statements.map((statement) => ({ ...statement, link })) : undefined;
}

/** What each sentence states. "Label this relationship owns." also tells which one was just meant. */
function readSentences(message: string, forms: ReturnType<typeof sentenceForms>) {
	const texts = sentencesIn(message, forms.entity);
	return texts.map((text, index) => {
		const statements = statementsIn(text, forms);
		const label = forms.labelsPrevious.exec(texts[index + 1] ?? "")?.groups?.["link"];
		return {
			text,
			statements:
				label && statements?.length ? linkedByLabel(statements, label, forms.diagram) : statements,
		};
	});
}

/**
 * Puts counts between rows of one table at its ends. A foreign key refers to at most one row, so
 * "many" counts the rows that hold it; a count that says nothing takes the end the others leave.
 */
function atEndsOfOneTable(
	statements: readonly Statement[],
	holdingEnd: "from" | "to",
): readonly (Statement & { readonly end: "from" | "to" })[] | undefined {
	const known = statements.map((statement) => ({
		...statement,
		counts: statement.counts ?? (isPlural(statement.cardinality) ? "holding" : undefined),
	}));
	const [first, ...others] = new Set(known.flatMap(({ counts }) => counts ?? []));
	const isOpen = known.some(({ counts }) => counts === undefined);
	if (isOpen && (first === undefined || others.length > 0)) return undefined;
	const left = first === "holding" ? "referred" : "holding";
	const referredEnd = holdingEnd === "from" ? "to" : "from";
	return known.map((statement) => ({
		...statement,
		end: (statement.counts ?? left) === "holding" ? holdingEnd : referredEnd,
	}));
}

/** The latest stated cardinality at each end. Markers win over counts in one message; a message that is unreadable or disagrees with itself resets both. */
function endsStated(
	messages: readonly (readonly Statement[] | undefined)[],
	relationship: Pick<ErRelationship, "from" | "to">,
	diagram: ErDiagram,
): EndCardinalities {
	const [from, to] = [entityAt(diagram, relationship.from), entityAt(diagram, relationship.to)];
	if (!from || !to) return {};
	const holdingEnd = from === to ? selfReferringEnd(diagram, relationship) : undefined;
	if (from === to && !holdingEnd) return {};
	const isAt = {
		from: new RegExp(`^${entityPattern(from)}$`, "iu"),
		to: new RegExp(`^${entityPattern(to)}$`, "iu"),
	};
	const links = diagram.relationships.filter((other) => {
		const joined = [entityAt(diagram, other.from), entityAt(diagram, other.to)];
		return joined.includes(from) && joined.includes(to) && (from !== to || joined[0] === joined[1]);
	});
	return messages.reduce<EndCardinalities>((earlier, statements) => {
		if (!statements) return {};
		const ends: EndCardinalities = {};
		const between = (holdingEnd ? (["from"] as const) : (["from", "to"] as const)).flatMap((end) =>
			statements
				.filter(
					({ subject, object }) =>
						isAt[end].test(object) && isAt[end === "from" ? "to" : "from"].test(subject),
				)
				.map((statement) => ({ ...statement, end })),
		);
		// A count that could be about any of several relationships unsettles them all.
		if (links.length > 1 && between.some(({ link }) => !link)) return {};
		const about = between.filter(({ link }) => links.length === 1 || link === relationship);
		const pair = holdingEnd ? atEndsOfOneTable(about, holdingEnd) : about;
		if (!pair) return {};
		const marks = pair.filter(({ marked }) => marked);
		for (const { end, cardinality } of marks.length > 0 ? marks : pair) {
			if (ends[end] !== undefined && ends[end] !== cardinality) return {};
			ends[end] = cardinality;
		}
		return { ...earlier, ...ends };
	}, {});
}

/** Whether a sentence only asks to explain something that is not in the diagram. */
const asksSomethingSeparate = (text: string, forms: ReturnType<typeof sentenceForms>) =>
	ASKS_FOR_EXPLANATION.test(text) &&
	!MAY_BE_ABOUT_THE_CHANGE.test(text) &&
	!forms.namesPart.test(text);

/** What each message states; undefined for one with any sentence that cannot be read. */
const RENAMES = new RegExp(
	spaced(
		`^${POLITE}(?:(?:rename|relabel) (?:(?:just|only) )?(?:the )?(?:(?:relationship|label) )?(?:from )?|(?:change|set) (?:(?:just|only) )?the (?:relationship )?label from )(?<was>${WORD})(?: (?:relationship|link|label))? (?:to|as) (?<now>${WORD})(?=[.!;,]|$| (?:and|but)\\b)`,
	),
	"iu",
);

/** The diagram with the label a relationship had before a sentence renamed it. */
function beforeRename(diagram: ErDiagram, sentence: string): ErDiagram {
	const { was = "", now = "" } = RENAMES.exec(sentence)?.groups ?? {};
	const named = (name: string) =>
		diagram.relationships.filter(({ label }) => label && isNamedAs(name, namePattern(label)));
	const [renamed, ...others] = named(now);
	if (!was || !renamed || others.length > 0 || named(was).length > 0) return diagram;
	return {
		...diagram,
		relationships: diagram.relationships.map((relationship) =>
			relationship === renamed ? { ...relationship, label: was } : relationship,
		),
	};
}

/** For each message, the diagram with the labels its relationships had then. */
function diagramsThen(messages: readonly string[], diagram: ErDiagram): readonly ErDiagram[] {
	const diagrams: ErDiagram[] = [];
	let then = diagram;
	for (const message of messages.toReversed()) {
		diagrams.push(then);
		then = sentencesIn(message, WORD).toReversed().reduce(beforeRename, then);
	}
	return diagrams.toReversed();
}

function readMessages(messages: readonly string[], diagram: ErDiagram) {
	const formsOf = new Map<ErDiagram, ReturnType<typeof sentenceForms>>();
	const diagrams = diagramsThen(messages, diagram);
	return messages.map((message, index) => {
		const then = diagrams[index] ?? diagram;
		const forms = formsOf.get(then) ?? sentenceForms(then);
		formsOf.set(then, forms);
		const sentences = readSentences(message, forms);
		const marksEnds = sentences.some(({ text }) => forms.markedPair.test(text));
		const read = sentences.map(({ text, statements }) =>
			(marksEnds && forms.prefersMarks.test(text)) || asksSomethingSeparate(text, forms)
				? []
				: statements?.map((statement): Statement => ({
						...statement,
						link:
							statement.link && diagram.relationships[then.relationships.indexOf(statement.link)],
					})),
		);
		return read.includes(undefined) ? undefined : read.flatMap((statements) => statements ?? []);
	});
}

const ASKS_FOR_WORDS =
	/\?\s*$|\b(?:explain|describe|tell|write|give|list|suggest|recommend|compare|summari[sz]e|answer|provide|mention|what|why|how)\b/iu;
const ASKS_FOR_EXPLANATION =
	/^(?:(?:and|also|then|please|finally),? )*(?:(?:briefly )?(?:explain|describe|define)|tell me|what(?:['’]s| is| are| does| do)) /iu;
const MAY_BE_ABOUT_THE_CHANGE =
	/\b(?:if|whether|should|would|could|instead|rather|but|why|better|wrong|correct|chang\w*|one|zero|many|several|multiple|single|optional|required|relationships?|cardinalit\w*|diagram|schema|it|this|that|these|those|they)\b|\d|[{[]/iu;
const ABOUT_MARKS = /\b(?:marks?|markers?|circles?|bars?|visuals?|notation)\b/iu;

export const asksForWords = (message: string): readonly string[] =>
	sentencesIn(message, "(?!)").filter((sentence) => ASKS_FOR_WORDS.test(sentence));

/** The parts of a sentence about a unique key, by what they ask to do with it. */
const uniqueClauses = (sentence: string) =>
	withNonunique(sentence)
		.split(CLAUSE_START)
		.filter((clause) => /\b(?:unique(?:ness)?|uk)\b/iu.test(clause))
		.map((clause) => ({
			clause,
			asksTo: /^(?:remove|drop|delete)\b/iu.test(clause)
				? ("remove" as const)
				: /^(?:keep|leave|preserve|retain)\b/iu.test(clause)
					? ("keep" as const)
					: ("add" as const),
		}));

interface NamedColumn {
	readonly entity: ErEntity;
	readonly field: ErField;
}

/** The columns a clause names, without those a foreign key in it points to. */
function columnsNamed(
	clause: string,
	diagram: ErDiagram,
	forms: ReturnType<typeof sentenceForms>,
): readonly NamedColumn[] {
	const own = clause.replaceAll(forms.referencedColumn, "");
	const named = [...own.matchAll(forms.column)].flatMap(({ groups }) => {
		const entity = diagram.entities.find((candidate) =>
			new RegExp(`^${entityPattern(candidate)}$`, "iu").test(
				groups?.["owner"] ?? groups?.["table"] ?? "",
			),
		);
		const field = entity?.fields.find(({ name }) =>
			new RegExp(`^${namePattern(name)}$`, "iu").test(groups?.["named"] ?? groups?.["bare"] ?? ""),
		);
		return entity && field ? [{ entity, field }] : [];
	});
	if (named.length > 0) return named;
	const bare = own.match(forms.ownColumn) ?? [];
	return diagram.entities.flatMap((entity) =>
		entity.fields
			.filter(({ name }) => bare.some((column) => isNamedAs(column, namePattern(name))))
			.map((field) => ({ entity, field })),
	);
}

/** The clauses of a sentence that say a key is not unique, or none when the sentence may not mean it. */
function nonuniqueClauses(sentence: string, forms: ReturnType<typeof sentenceForms>): string[] {
	if (!MENTIONS_UNIQUE.test(sentence)) return [];
	const parts = statementsInWhole(sentence, forms)
		? undefined
		: requestAfterStatements(sentence, forms);
	const introduction = parts ? undefined : countsIntroduced(sentence, forms)?.introduction;
	if (introduction !== undefined) return nonuniqueClauses(introduction, forms);
	const clauses = (parts ? [parts.first, parts.request] : [sentence]).flatMap((part) =>
		nonuniqueClausesInWhole(part, forms),
	);
	if (clauses.length > 0) return clauses;
	const isKept = [sentence, sentence.split(REQUEST_TAIL)[0] ?? ""].some(forms.isPreserving);
	return (isKept ? (plainKeyWords(sentence).match(forms.keptNonunique) ?? []) : []).filter(
		(clause) => columnsNamed(clause, forms.diagram, forms).length > 0,
	);
}

/** The parts of a sentence about keys that each speak about their own columns. */
const clausesOf = (plain: string, forms: ReturnType<typeof sentenceForms>): readonly string[] =>
	plain.split(forms.clauseStart).reduce<string[]>((done, part) => {
		const last = done.at(-1);
		// "Both A.x and B.x are nonunique" is one clause.
		const isOpen =
			/\.[\w-]+$/u.test(last ?? "") &&
			!/\b(?:is|are|as|has|have|must|should|to|keep|leave|preserve|retain)\b/iu.test(last ?? "");
		return isOpen ? [...done.slice(0, -1), `${last} and ${part.trim()}`] : [...done, part.trim()];
	}, []);

function nonuniqueClausesInWhole(
	sentence: string,
	forms: ReturnType<typeof sentenceForms>,
): string[] {
	if (sentence.length > MAX_SENTENCE_LENGTH || CONDITIONS.test(sentence)) return [];
	const plain = plainKeyWords(sentence);
	if (!NONUNIQUE.test(plain)) return [];
	const clauses = clausesOf(plain, forms);
	return clauses.filter(
		(clause, index) =>
			NONUNIQUE.test(clause) &&
			!UNIQUE.test(clause) &&
			forms.isAboutKeys(clause) &&
			clauses
				.slice(0, index)
				.every(
					(earlier) =>
						forms.startsRequestOrColumn.test(`${earlier} `) &&
						!/\b(?:not|never)$|n['’]t$/iu.test(earlier),
				),
	);
}

const MAY_ASK_FOR_UNIQUE =
	/unique|constraint|\b(?:enforc\w*|duplicat\w*|guarantee\w*|prevent\w*|limit\w*|restrict\w*|only once|at most once)\b/iu;

const EDITS_ONE_COLUMN =
	/^(?:please )?(?:change|switch|convert|turn|update|make|mark|set)\b(?!.*\b(?:both|all|every|each)\b)/iu;

/** The columns the user said are not unique and has not since asked to make unique. */
function nonuniqueKeys(
	messages: readonly string[],
	read: ReturnType<typeof readMessages>,
	diagram: ErDiagram,
	forms: ReturnType<typeof sentenceForms>,
): readonly NamedColumn[] {
	const foreignKeys = diagram.entities.flatMap((entity) =>
		entity.fields.filter(({ fk }) => fk).map((field) => ({ entity, field })),
	);
	/** The foreign keys a text names, by table and column or by a column of the tables in it. */
	const keysIn = (text: string) => {
		const own = text.replaceAll(forms.referencedColumn, "");
		const named = columnsNamed(own, diagram, forms);
		if (named.length > 0) return named;
		const tables = own.match(forms.table) ?? [];
		const sameName = foreignKeys.filter(({ field }) =>
			new RegExp(wholeName(namePattern(field.name)), "iu").test(own),
		);
		const inTables = sameName.filter(({ entity }) =>
			tables.some((table) => new RegExp(`^${entityPattern(entity)}$`, "iu").test(table)),
		);
		if (inTables.length > 0) return inTables;
		return EDITS_ONE_COLUMN.test(own) && sameName.length > 1 ? [] : sameName;
	};
	/** The keys a clause such as "it is nonunique" or "both are nonunique" speaks about. */
	const keysMeant = (clause: string, sentence: string, sentenceBefore: string) => {
		const named = keysIn(clause);
		if (named.length > 0) return named;
		if (/\b(?:all|every|each)\b/iu.test(clause)) return foreignKeys;
		const count = /\bboth\b/iu.test(clause) ? 2 : 1;
		const [own = [], before = []] = [sentence, sentenceBefore].map((text) =>
			keysIn(text).filter(({ field }) => field.fk),
		);
		return [own, before, foreignKeys].find((keys) => keys.length === count) ?? [];
	};
	return messages
		.slice(read.slice(0, -1).lastIndexOf(undefined) + 1)
		.map((message) => sentencesIn(message, forms.entity))
		.flatMap((sentences, message, { length }) =>
			sentences.map((text, index) => ({
				text,
				before: sentences[index - 1] ?? "",
				isLatest: message === length - 1,
			})),
		)
		.reduce<readonly NamedColumn[]>((earlier, { text, before, isLatest }) => {
			const clauses = nonuniqueClauses(text, forms);
			if (clauses.length > 0)
				return [...earlier, ...clauses.flatMap((clause) => keysMeant(clause, text, before))];
			// An unread "That was the old model." may take back what was said before it.
			if (!statementsIn(text, forms)) {
				if (/^(?:that|this|it|they|these|those)\b/iu.test(text)) return [];
				if (!isLatest) return earlier;
				if (MAY_ASK_FOR_UNIQUE.test(text)) return [];
				const named = keysIn(text);
				return earlier.filter(({ field }) => !named.some((column) => column.field === field));
			}
			const asked = uniqueClauses(text);
			const unique = asked
				.filter(({ asksTo }) => asksTo !== "remove")
				.flatMap(({ clause }) => columnsNamed(clause, diagram, forms));
			const freed = asked
				.filter(({ asksTo }) => asksTo === "remove")
				.flatMap(({ clause }) => keysMeant(clause, text, before));
			return [
				...earlier.filter(({ field }) => !unique.some((column) => column.field === field)),
				...freed,
			];
		}, []);
}

/** What the user said that the reply to an accepted diagram must answer or compare with it. */
export function readRequest(messages: readonly string[], diagram: ErDiagram) {
	const forms = sentenceForms(diagram);
	const read = readMessages(messages, diagram);
	const sentences = readSentences(messages.at(-1) ?? "", forms);
	const unread = sentences.flatMap(({ text, statements }) => (statements ? [] : [text]));
	const asks = unread.filter((text) => ASKS_FOR_WORDS.test(text));
	// Only the note about a conflict may look past a sentence; an exchange needs the whole message.
	const latest = unread.every((text) => ASKS_FOR_WORDS.test(text) || ABOUT_MARKS.test(text))
		? sentences.flatMap(({ statements }) => statements ?? [])
		: undefined;
	const addedFields = sentences
		.flatMap(({ text }) => [
			...[...text.matchAll(forms.addedField)].map(({ groups }) => ({
				entity: groups?.["entity"],
				name: groups?.["after"] ?? groups?.["before"] ?? "",
				type: groups?.["type"],
			})),
			...[...text.matchAll(forms.addedColumns)]
				.flatMap(({ groups }) => [...(groups?.["columns"] ?? "").matchAll(forms.addedColumn)])
				.map(({ groups }) => ({
					entity: groups?.["entity"],
					name: groups?.["name"] ?? "",
					type: groups?.["type"],
				})),
		])
		.map(({ entity: owner = "", name, type }) => ({
			field: new RegExp(`^${namePattern(name)}$`, "iu"),
			name,
			type,
			entity: diagram.entities.find((entity) =>
				new RegExp(`^${entityPattern(entity)}$`, "iu").test(owner),
			),
		}));
	const removedFields = sentences
		.flatMap(({ text }) => [...text.matchAll(forms.removedColumns)])
		.flatMap(({ groups }) => [...(groups?.["columns"] ?? "").matchAll(forms.removedColumn)])
		.flatMap(({ groups }) => {
			const { entity: owner = "", name = "" } = groups ?? {};
			const entity = diagram.entities.find((other) => isNamedAs(owner, entityPattern(other)));
			return entity ? [{ entity, name, field: new RegExp(`^${namePattern(name)}$`, "iu") }] : [];
		});
	/** Whether the user has since made a foreign key optional or required against a count. */
	const isOutdated = (relationship: Pick<ErRelationship, "from" | "to">) =>
		(["from", "to"] as const).some((holding) => {
			const referred = holding === "from" ? "to" : "from";
			const { field: name } = parseErEnd(relationship[holding]);
			const field = entityAt(diagram, relationship[holding])?.fields.find(
				(column) => name !== undefined && erNameKey(column.name) === erNameKey(name),
			);
			const count = endsStated(read, relationship, diagram)[referred];
			if (!field?.fk || (count !== "one" && count !== "zero-or-one")) return false;
			const counted = read.findLastIndex(
				(message) => endsStated([message], relationship, diagram)[referred],
			);
			const since = nullabilityStated(messages.slice(counted + 1), field.name);
			return count === "one" ? since.nullable : since.neverNull;
		});
	return {
		asks,
		removedFields,
		addedFields,
		isSpecific:
			addedFields.length > 0 ||
			sentences.some(
				({ text, statements }) =>
					(statements && statements.length > 0) ||
					forms.keepRequest.test(text) ||
					forms.isPreserving(text) ||
					forms.isAboutKeys(text) ||
					(statements && requestAfterStatements(text, forms) !== undefined),
			),
		asksForMore: unread.some((text) => !ASKS_FOR_WORDS.test(text) && !ABOUT_MARKS.test(text)),
		endsOf: (relationship: Pick<ErRelationship, "from" | "to">) => {
			const stated = (statements: typeof read, marked?: boolean) =>
				endsStated(
					statements.map((message) =>
						message?.filter((statement) => marked === undefined || statement.marked === marked),
					),
					relationship,
					diagram,
				);
			return {
				counts: stated([...read.slice(0, -1), latest], false),
				newMarks: stated([latest], true),
				ends: isOutdated(relationship) ? {} : stated(read),
			};
		},
		uniqueKeys: sentences
			.filter(({ statements }) => statements)
			.flatMap(({ text }) => uniqueClauses(text))
			.flatMap(({ clause, asksTo }) => {
				const columns = columnsNamed(clause, diagram, forms);
				// Several columns may be meant as one key together.
				return asksTo === "add" && columns.length > 1
					? []
					: columns.map((column) => ({ ...column, asksTo }));
			}),
		nonuniqueKeys: nonuniqueKeys(messages, read, diagram, forms),
		statesNonunique: sentences.some(({ text }) => nonuniqueClauses(text, forms).length > 0),
		statesCounts: sentences.some(({ statements }) => statements && statements.length > 0),
		keepsForeignKey: sentences.some(({ text }) => forms.keepsForeignKey.test(text)),
	};
}

const columnPattern = (column: string) =>
	String.raw`(?<![\w-])${column.replaceAll(/[^\p{L}\p{N}]+/gu, String.raw`[\s_-]*`)}(?![\w-])`;

const linesOf = (messages: readonly string[]) =>
	messages.flatMap((message) => message.replaceAll(/[*`"]/gu, "").split(/[.;!?]\s|\n+/u));

/** What the user last wrote about a column being empty, however the sentence is worded. */
export function nullabilityStated(messages: readonly string[], column: string) {
	const name = columnPattern(column);
	const near = (marker: string) => `${name}.{0,200}${marker}|${marker}.{0,200}${name}`;
	const beside = (marker: string) =>
		String.raw`${name}(?:\s+(?!and\b)[\w-]+){0,3}?\s+(?:${marker})\b|\b(?:${marker})\s+${name}`;
	const neverNull = new RegExp(
		String.raw`${near(String.raw`\b(?:not[\s_-]+null|non-?null)`)}|${name}(?:\s+(?!and\b)[\w()]+){0,4}?\s+\(?(?:pk\b|primary\s+key)|primary\s+key\s*\([^)]{0,200}${name}|${beside("required|mandatory")}`,
		"iu",
	);
	const nullable = new RegExp(
		`${near(String.raw`\bnullable\b`)}|${beside(String.raw`optional|(?:can|may)\s+be\s+(?:null|empty)`)}`,
		"iu",
	);
	const stated = messages.map((message) => {
		const lines = linesOf([message]).map(withoutFormerState);
		return {
			neverNull: lines.some((line) => neverNull.test(line)),
			nullable: lines.some((line) => nullable.test(line)),
		};
	});
	return (
		stated.findLast((message) => message.neverNull || message.nullable) ?? {
			neverNull: false,
			nullable: false,
		}
	);
}

export const isPlural = (cardinality: ErCardinality) =>
	cardinality !== "one" && cardinality !== "zero-or-one";

/** Whether a drawn cardinality is what the user stated. A plain "many" does not say which kind. */
export const allows = (stated: ErCardinality, drawn: ErCardinality) =>
	stated === drawn || (stated === "many" && isPlural(drawn));

/** Whether two rows of the entity can never hold the same value in this column. */
export const isUniqueColumn = (entity: ErEntity, field: ErField) =>
	field.unique === true || (field.pk === true && entity.fields.filter(({ pk }) => pk).length === 1);

export function asksForUnique(messages: readonly string[], column: string): boolean {
	const name = new RegExp(columnPattern(column), "iu");
	return linesOf(messages)
		.flatMap(uniqueClauses)
		.some(({ clause, asksTo }) => asksTo === "add" && name.test(clause));
}

/**
 * Whether the key at one end rules out what the user stated at that end or at the other. A unique
 * key left from an earlier turn does not rule out a count the user stated after it, and neither does
 * a key the user made nullable in so many words before or beside the count.
 */
function keyContradicts(
	messages: readonly string[],
	countedInMessage: number,
	holder: ErEntity,
	end: string,
	atHolder: ErCardinality,
	atReferenced: ErCardinality,
	meantNullable: (field: ErField) => boolean | undefined,
): boolean {
	const { field: named } = parseErEnd(end);
	const columns = holder.fields.filter((field) =>
		named === undefined
			? field.fk
			: erNameKey(field.name) === erNameKey(named) && (field.fk || !field.pk),
	);
	return columns.some((column) => {
		if (named !== undefined && column.fk) {
			const isLeftFromEarlier =
				!column.pk &&
				countedInMessage > 0 &&
				!asksForUnique(messages.slice(countedInMessage), column.name);
			if (
				isPlural(atReferenced) ||
				(isPlural(atHolder) && isUniqueColumn(holder, column) && !isLeftFromEarlier)
			)
				return true;
		}
		if (isPlural(atReferenced)) return false;
		const stated = nullabilityStated(messages, column.name);
		const meant = meantNullable(column);
		if (atReferenced === "one")
			return meant === undefined ? column.nullable || stated.nullable : !meant && column.nullable;
		return column.pk || !(meant ?? !stated.neverNull);
	});
}

/**
 * The cardinalities the user's sentences give a relationship, or undefined when they do not settle
 * both ends. "Each A has zero or many B" counts the B rows, so it states the cardinality at B.
 */
export function statedCardinalities(
	messages: readonly string[],
	diagram: ErDiagram,
): (
	relationship: ErRelationship,
) => Pick<ErRelationship, "fromCardinality" | "toCardinality"> | undefined {
	let read: ReturnType<typeof readMessages> | undefined;
	let nullability: ReturnType<typeof keyNullability> | undefined;
	return (relationship) => {
		const { from, to, fromCardinality, toCardinality } = relationship;
		const [fromEntity, toEntity] = [entityAt(diagram, from), entityAt(diagram, to)];
		if (!fromEntity || !toEntity) return undefined;
		read ??= readMessages(messages, diagram);
		const stated = endsStated(read, relationship, diagram);
		const lastCounted = (end: "from" | "to") =>
			read?.findLastIndex((message) => endsStated([message], relationship, diagram)[end]) ?? -1;
		/** Whether the user made a key nullable no later than the count, or required, or neither. */
		const meantNullable = (counted: "from" | "to") => (field: ErField) => {
			nullability ??= keyNullability(messages, diagram);
			const stated = nullability.get(field);
			return stated?.nullable && stated.since > lastCounted(counted) ? undefined : stated?.nullable;
		};
		if (
			!stated.from ||
			!stated.to ||
			keyContradicts(
				messages,
				lastCounted("from"),
				fromEntity,
				from,
				stated.from,
				stated.to,
				meantNullable("to"),
			) ||
			keyContradicts(
				messages,
				lastCounted("to"),
				toEntity,
				to,
				stated.to,
				stated.from,
				meantNullable("from"),
			)
		)
			return undefined;
		// A plain "many" leaves its kind to the call, which may have put it on the other end.
		const settled = (end: ErCardinality, sent: ErCardinality, sentAtOther: ErCardinality) =>
			end !== "many"
				? end
				: [sent, ...(stated.from === stated.to ? [] : [sentAtOther])].find(isPlural);
		const atFrom = settled(stated.from, fromCardinality, toCardinality);
		const atTo = settled(stated.to, toCardinality, fromCardinality);
		return atFrom && atTo ? { fromCardinality: atFrom, toCardinality: atTo } : undefined;
	};
}

/** Whether a sentence that states cardinalities goes on to ask for more than leaving things alone. */
function asksBesidesKeeping(text: string, forms: ReturnType<typeof sentenceForms>): boolean {
	if (statementsInWhole(text, forms)) return false;
	if (THAT_RELATIONSHIP.test(text)) return true;
	if (countsIntroduced(text, forms)) return true;
	const request = requestAfterStatements(text, forms)?.request;
	return request !== undefined && !forms.isPreserving(request);
}

/**
 * The diagram with the cardinalities the latest message gives its relationships, or undefined when
 * that message asks for anything else or leaves a relationship, an end or a value open.
 */
export function withStatedCardinalities(
	messages: readonly string[],
	diagram: ErDiagram,
): ErDiagram | undefined {
	const forms = sentenceForms(diagram);
	const sentences = readSentences(messages.at(-1) ?? "", forms);
	const asksForMore = sentences.some(
		({ text, statements }) =>
			!statements ||
			(statements.length === 0 && !forms.keepRequest.test(text)) ||
			asksBesidesKeeping(text, forms),
	);
	const statements = sentences.flatMap((sentence) => sentence.statements ?? []);
	if (asksForMore || statements.length === 0) return undefined;
	if (statements.some(({ cardinality }) => cardinality === "many")) return undefined;
	if (relationshipsToTurn(messages.slice(-1), diagram).size > 0) return undefined;

	const edits = diagram.relationships.map((relationship) => {
		const [from, to] = [entityAt(diagram, relationship.from), entityAt(diagram, relationship.to)];
		if (!from || !to || from === to) return { relationship, edited: relationship, count: 0 };
		const count = statements.filter((statement) => {
			const names = [statement.subject, statement.object];
			return [from, to].every((entity) => {
				const isEntity = new RegExp(`^${entityPattern(entity)}$`, "iu");
				return names.some((name) => isEntity.test(name));
			});
		}).length;
		const ends = endsStated([statements], relationship, diagram);
		const edited = {
			...relationship,
			fromCardinality: ends.from ?? relationship.fromCardinality,
			toCardinality: ends.to ?? relationship.toCardinality,
		};
		return { relationship, edited, count, isContradicted: count > 0 && !ends.from && !ends.to };
	});
	const stated = edits.filter(({ count }) => count > 0);
	const placed = stated.reduce((total, { count }) => total + count, 0);
	if (placed !== statements.length || stated.some(({ isContradicted }) => isContradicted))
		return undefined;

	const sameEnds = (
		left: ErRelationship,
		right: ReturnType<ReturnType<typeof statedCardinalities>>,
	) =>
		left.fromCardinality === right?.fromCardinality && left.toCardinality === right.toCardinality;
	const hasLabel = ({ label }: ErRelationship, form: (name: string) => string, text: string) =>
		label !== undefined && new RegExp(form(namePattern(label)), "iu").test(text);
	const namesOtherRelationship = sentences.some(({ text, statements: inSentence }) => {
		if (!inSentence?.length)
			return stated.some(
				({ relationship, edited }) =>
					!sameEnds(relationship, edited) && hasLabel(relationship, wholeName, text),
			);
		const named = /\bthe\s+([\p{L}\p{N}\s_-]+?)\s+relationship\b/iu.exec(text)?.[1];
		return (
			named !== undefined &&
			!stated.some(({ relationship }) => hasLabel(relationship, (name) => `^${name}$`, named))
		);
	});
	if (namesOtherRelationship) return undefined;

	const changed = { ...diagram, relationships: edits.map(({ edited }) => edited) };
	const statedFor = statedCardinalities(messages, changed);
	return stated.every(({ edited }) => sameEnds(edited, statedFor(edited))) ? changed : undefined;
}

/** Whether a stated end, such as "Order.customer_id" or "the Order table", is this one. */
function isEndNamed(diagram: ErDiagram, end: string, written: string): boolean {
	const entity = entityAt(diagram, end);
	const [name = "", table] = written
		.replaceAll(/^the\s+|\s+(?:table|entity|side|end|foreign\s+key)$/giu, "")
		.split(".")
		.toReversed();
	if (!entity) return false;
	const { field } = parseErEnd(end);
	const isKey = entity.fields.some(
		({ name: column, fk }) => fk && field !== undefined && erNameKey(column) === erNameKey(field),
	);
	if (field !== undefined && !isKey && /\sforeign\s+key$/iu.test(written)) return false;
	const isColumn = field === undefined || isNamedAs(name, namePattern(field));
	return table === undefined
		? isNamedAs(name, entityPattern(entity)) || (field !== undefined && isColumn)
		: isNamedAs(table, entityPattern(entity)) && isColumn;
}

/** The relationships a sentence draws from one end to another, and whether that turns them round. */
function linksDirected(text: string, forms: ReturnType<typeof sentenceForms>, textBefore = "") {
	const { diagram } = forms;
	return [...text.matchAll(forms.direction)].flatMap(({ index, groups }) => {
		const { start = "", finish = "" } = groups ?? {};
		const runs = (from: string, to: string) =>
			isEndNamed(diagram, from, start) && isEndNamed(diagram, to, finish);
		const found = diagram.relationships.filter(({ from, to }) => runs(from, to) !== runs(to, from));
		const labelledIn = (written: string) =>
			found.filter(
				({ label }) => label && new RegExp(wholeName(namePattern(label)), "iu").test(written),
			);
		const lines = BEFORE_DIRECTION.exec(text.slice(0, index))?.groups?.["lines"];
		const isPair = lines !== undefined && /^(?:both|them)/iu.test(lines);
		const labelled = labelledIn(text);
		// "Label them creates and reviews. Represent both ..." is not about a third relationship.
		const meant = isPair && labelled.length === 0 ? labelledIn(textBefore) : labelled;
		const links = meant.length > 0 ? meant : found;
		const most = lines === undefined ? 1 : isPair ? 2 : links.length;
		return links.length > most
			? []
			: links.map((link) => ({ link, isTurned: !runs(link.from, link.to) }));
	});
}

/** The relationships whose call runs against the direction the user last asked for. */
export function relationshipsToTurn(
	messages: readonly string[],
	diagram: ErDiagram,
): ReadonlySet<ErRelationship> {
	const forms = sentenceForms(diagram);
	const isTurned = new Map<ErRelationship, boolean>();
	for (const [index, read] of readMessages(messages, diagram).entries()) {
		if (!read) {
			isTurned.clear();
			continue;
		}
		const inMessage = new Map<ErRelationship, Set<boolean>>();
		const sentences = sentencesIn(messages[index] ?? "", forms.entity);
		for (const [at, text] of sentences.entries())
			for (const { link, isTurned: turns } of linksDirected(text, forms, sentences[at - 1]))
				inMessage.set(link, (inMessage.get(link) ?? new Set()).add(turns));
		for (const [link, turns] of inMessage)
			if (turns.size === 1) isTurned.set(link, turns.has(true));
			else isTurned.delete(link);
	}
	return new Set([...isTurned].flatMap(([link, turns]) => (turns ? [link] : [])));
}

interface StatedKey {
	readonly entity: ErEntity;
	readonly field: ErField;
	readonly primary: boolean;
	readonly foreign: boolean;
}

/** The columns a sentence lists or describes, each with the words that say what it is. */
function columnMarks(text: string, diagram: ErDiagram, forms: ReturnType<typeof sentenceForms>) {
	const isNamed = (name: string, pattern: string) => new RegExp(`^${pattern}$`, "iu").test(name);
	const keysOf = (entities: readonly ErEntity[], column: string, marks: string) =>
		entities.flatMap((entity) =>
			entity.fields
				.filter((field) => isNamed(column.split(".").at(-1) ?? "", namePattern(field.name)))
				.map((field) => ({ entity, field, marks })),
		);
	const owners = [...text.matchAll(forms.columnOwners)];
	const listed = owners.flatMap(({ index, 0: start, groups }, position) => {
		const names = (groups?.["entities"] ?? groups?.["listed"] ?? "").split(
			/\s*,\s*(?:and\s+)?|\s+and\s+/iu,
		);
		const isEvery = !groups?.["entities"] && !groups?.["listed"];
		const entities = diagram.entities.filter(
			(entity) => isEvery || names.some((name) => isNamed(name, entityPattern(entity))),
		);
		const columns = text.slice(index + start.length, owners[position + 1]?.index);
		return [...columns.matchAll(forms.columnMarkers)].flatMap(({ groups: found }) =>
			keysOf(entities, found?.["column"] ?? "", found?.["short"] ?? found?.["long"] ?? ""),
		);
	});
	const linked = [...text.matchAll(forms.columnRoles)].flatMap(({ groups }) => {
		const holder = groups?.["owner"] ?? groups?.["table"] ?? groups?.["holder"] ?? "";
		return keysOf(
			diagram.entities.filter((entity) => isNamed(holder, entityPattern(entity))),
			groups?.["named"] ?? groups?.["bare"] ?? groups?.["held"] ?? "",
			groups?.["marks"] ?? groups?.["heldMarks"] ?? "",
		);
	});
	return [...listed, ...linked];
}

const MARKS_EMPTY = /\b(?:nullable|optional)\b/iu;
const MARKS_FILLED = /\b(?:required|mandatory)\b/iu;
const MENTIONS_NULLABILITY = /null|empty|optional|required|mandatory/iu;
const NEGATES = /\b(?:not|never|non|no|without|remove|drop|delete)\b|n['’]t\b/iu;

/**
 * Whether the user's sentences make each foreign key nullable or required, with the message since
 * which they do. Wording that does not say which column it means and a message Studio cannot read
 * take it back.
 */
export function keyNullability(
	messages: readonly string[],
	diagram: ErDiagram,
): ReadonlyMap<ErField, { readonly nullable: boolean; readonly since: number }> {
	const stated = new Map<ErField, { readonly nullable: boolean; readonly since: number }>();
	if (!messages.some((message) => MENTIONS_NULLABILITY.test(message))) return stated;
	const forms = sentenceForms(diagram);
	const isEmptyIn = (marks: string) =>
		CONDITIONS.test(marks) ||
		NEGATES.test(marks) ||
		MARKS_EMPTY.test(marks) === MARKS_FILLED.test(marks)
			? undefined
			: MARKS_EMPTY.test(marks);
	for (const [index, read] of readMessages(messages, diagram).entries()) {
		if (!read) {
			stated.clear();
			continue;
		}
		const set = (field: ErField, nullable: boolean | undefined) => {
			if (nullable === undefined) stated.delete(field);
			else if (stated.get(field)?.nullable !== nullable)
				stated.set(field, { nullable, since: index });
		};
		let before: readonly ErField[] = [];
		for (const text of sentencesIn(messages[index] ?? "", forms.entity)) {
			const plain = plainKeyWords(text)
				.replaceAll(forms.statement, "")
				.replaceAll(forms.direction, "");
			const described = columnMarks(plain, diagram, forms).filter(
				({ marks }) => MARKS_EMPTY.test(marks) || MARKS_FILLED.test(marks),
			);
			for (const { field, marks } of described) set(field, isEmptyIn(marks));
			for (const clause of clausesOf(plain, forms)) {
				const own = clause.replaceAll(forms.referencedColumn, "");
				const named = new Set(columnsNamed(clause, diagram, forms).map(({ field }) => field));
				const isDescribed = described.some(({ field }) => named.has(field));
				if (!isDescribed && (MARKS_EMPTY.test(own) || MARKS_FILLED.test(own))) {
					const meant = named.size > 0 ? [...named] : /\b(?:it|its)\b/iu.test(own) ? before : [];
					const isClear = meant.length === 1 || (/\bare\b/iu.test(own) && !UNIQUE.test(own));
					const unclear = diagram.entities
						.flatMap(({ fields }) => fields)
						.filter(({ name }) => new RegExp(wholeName(namePattern(name)), "iu").test(own));
					for (const field of meant.length > 0 ? meant : unclear)
						set(field, isClear && meant.length > 0 ? isEmptyIn(own) : undefined);
				}
				if (named.size > 0) before = [...named];
			}
		}
	}
	return new Map([...stated].filter(([{ fk, pk }]) => fk && !pk));
}

/**
 * The keys the user's sentences give each table, forgetting all of them at a message that is
 * unreadable or words a key in a way that does not say which column has it.
 */
export function statedKeys(messages: readonly string[], diagram: ErDiagram): readonly StatedKey[] {
	const forms = sentenceForms(diagram);
	const read = readMessages(messages, diagram);
	const lastUnread = messages.findLastIndex(
		(message, index) =>
			!read[index] ||
			sentencesIn(message, forms.entity).some(
				(text) =>
					!forms.request.test(text) &&
					!forms.isPreserving(text) &&
					forms.isAboutKeys(text) &&
					(!NONUNIQUE.test(withNonunique(text)) || /\b(?:primary|pk|composite)\b/iu.test(text)),
			),
	);
	return messages
		.slice(lastUnread + 1)
		.flatMap((message) => sentencesIn(message, forms.entity))
		.flatMap((text) =>
			columnMarks(text, diagram, forms).map(({ entity, field, marks }) => ({
				entity,
				field,
				primary: /\b(?:pk|primary\s+key)\b/iu.test(marks),
				foreign: /\b(?:fk|foreign\s+key)\b/iu.test(marks),
			})),
		);
}
