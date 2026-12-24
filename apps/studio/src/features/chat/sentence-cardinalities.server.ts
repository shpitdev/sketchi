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
	String.raw`(?:uuid|int|integer|text|string|date|timestamp|pk|fk|uk|unique|nullable|not[\s-]null|primary key|foreign key)`,
);
const PARTS = "(?:entities|tables|relationships|fields|columns|keys|labels|title|cardinalities)";
const ITS = "(?:its|their|an?|the)(?: (?:sole|only|single))?";
const HEADING = "(?:entities|relationships|cardinalities)";
const POLITE = spaced(
	"(?:(?:please|can you|could you|now|then|also|still|(?:yes|ok|okay|sure),?) )*",
);
const UNIQUE_KEY = spaced("(?:uniqueness|uk|unique(?: (?:constraint|key|flag|marker|index))?)");
const CLAUSE_START =
	/(?=\b(?:remove|drop|delete|keep|leave|preserve|retain|has|have|draw|create|make|build|sketch|show)\b)/iu;
const KEY_SENTENCE_WORDS = new Set(
	"a an the its their it this that which each every both all has have is are be must should as to on in of and also too together only sole single same own composite shared share shares primary foreign key keys pk fk column columns field fields references referencing refers points use uses still remain remains stay stays nonunique deliberately intentionally explicitly".split(
		" ",
	),
);
const KEEP_SENTENCE_WORDS = new Set([
	...KEY_SENTENCE_WORDS,
	..."keep leave preserve retain existing unchanged entities tables relationships cardinalities labels two three four five".split(
		" ",
	),
]);
const UNIQUE_CONSTRAINT = String.raw`unique (?:constraint|key|index)`;
const NOT_UNIQUE: readonly (readonly [RegExp, string])[] = [
	[/\b(is|are)n['’]t\b/giu, "$1 not"],
	[/\bnone\b((?:(?!\b(?:none|unique)\b).)*?)\b(is|are) unique\b/giu, "all$1$2 nonunique"],
	[/\bneither\b((?:(?!\b(?:neither|unique)\b).)*?)\b(is|are) unique\b/giu, "both$1$2 nonunique"],
	[/^(?:do not|don['’]t) (?:make|mark|set) (.+?) (?:as )?unique\b/giu, "$1 is nonunique"],
	[
		new RegExp(
			`^(?:do not|don['’]t) (?:add|put) (?:an?|any) ${UNIQUE_CONSTRAINT} (?:to|on) ([^!]+?)(?=[.!]*$)`,
			"giu",
		),
		"$1 is nonunique",
	],
	[new RegExp(`\\b(?:no|without an?) ${UNIQUE_CONSTRAINT}\\b`, "giu"), "nonunique"],
	[/(?<!\bnot )\bnon[\s-]?unique\b|\bnot (?:be )?(?:an? )?unique\b/giu, "nonunique"],
];
/** The sentence with "neither key is unique", "not unique" and the like written as "nonunique". */
const withNonunique = (sentence: string) =>
	NOT_UNIQUE.reduce(
		(text, [wording, replacement]) => text.replaceAll(wording, replacement),
		sentence,
	).replaceAll(/\bboth\b.*\bnonunique\b/giu, (text) => text.replaceAll(/\bnor\b/giu, "and"));
/** Words that may stand beside "nonunique" and say nothing about it. */
const NULLABILITY_WORDS = "nullable required optional mandatory uuid int integer text string".split(
	" ",
);
const CAN_BE_NULL = /\b(?:can|may) be (?:null|empty)\b/giu;
const NOT_NULL = /\bnot[\s-]null(?:able)?\b/giu;
const CONDITIONS = /\?|\b(?:if|unless|until|except|maybe|perhaps|whether|or)\b/iu;
const NONUNIQUE = /\bnonunique\b/iu;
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
const entityPattern = (entity: ErEntity) => namePattern(entity.id, erEntityName(entity));

const entityAt = (diagram: ErDiagram, end: string) =>
	diagram.entities.find((entity) => entity.id === parseErEnd(end).entity);

/** The verb a relationship label such as "writes books" starts with. */
function labelVerb(label: string | undefined): string | undefined {
	const verb = /^\s*(\p{L}{2,}?)s?(?![\p{L}\p{N}])/u.exec(label?.toLowerCase() ?? "")?.[1];
	const isKnown = [verb, `${verb}s`].some((form) => new RegExp(`^${VERB}$`, "iu").test(form ?? ""));
	return verb && !isKnown ? `${verb}s?` : undefined;
}

function sentencesIn(message: string, entity: string): string[] {
	const isName = new RegExp(String.raw`^(?:[\w.-]+|${entity})$`, "iu");
	return message
		.replaceAll(/["“]([^"“”\n]*)["”]/gu, (_quote, text: string) =>
			isName.test(text) ? text : "quoted",
		)
		.replaceAll(/[*`]/gu, "")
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
	alsoKnown: readonly string[] = [],
): (sentence: string) => boolean {
	const columns = new RegExp(field, "giu");
	const owners = new RegExp(String.raw`(?<![\w.-])${entityName}['’]s?(?!\w)`, "giu");
	const tables = new RegExp(wholeName(entityName), "giu");
	return (sentence) => {
		const words = withNonunique(sentence)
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
			/\b(?:keys?|pk|fk|nonunique)\b/u.test(text) &&
			words.every((word) => word.startsWith("@") || known.has(word) || alsoKnown.includes(word)) &&
			!/\b(?:has|have|is|are|as|use|uses|an?|its|their|only|sole|single|same|own)(?: (?:the|both|each|every|all|also))* @table/u.test(
				text,
			)
		);
	};
}

/** The sentences Studio can read. They are whole: a word outside these forms makes one unreadable. */
function sentenceForms(diagram: ErDiagram) {
	const entityName = oneOf(...diagram.entities.map(entityPattern));
	const entity = wholeName(entityName);
	const fields = diagram.entities.flatMap((owner) => owner.fields.map(({ name }) => name));
	const field = wholeName(String.raw`(?:${entityName}\.)?${namePattern(...fields)}`);
	// A verb listed twice would double the matching time with every statement in a sentence.
	const labelVerbs = [
		...new Set(diagram.relationships.flatMap(({ label }) => labelVerb(label) ?? [])),
	];
	const verb = labelVerbs.length > 0 ? `(?:${VERB}|(?<labelVerb>${oneOf(...labelVerbs)}))` : VERB;
	const adverbs = String.raw`(?:(?:still|now|also|always)\s+)?(?:(?:must|should|(?<may>can|may))\s+)?`;
	const statement = String.raw`(?:each|every|any|an?)\s+(?<subject>${entity})\s+${adverbs}${verb}\s+(?:(?<one>${EXACTLY_ONE})|(?<optional>${ZERO_OR_ONE})|(?<oneOrMany>${ONE_OR_MANY})|(?<zeroOrMany>${ZERO_OR_MANY})|many)\s+(?<object>${entity})`;
	const mark = String.raw`(?:${CIRCLE_AND_BAR}|${ZERO_OR_ONE}|(?<one>${SINGLE_BAR}|${EXACTLY_ONE}))\s+(?:at|on)\s+(?:the\s+)?(?<entity>${entity})(?:\s+(?:end|side))?`;
	const counted = String.raw`${oneOf(EXACTLY_ONE, ZERO_OR_ONE, ONE_OR_MANY, ZERO_OR_MANY)}\s+${entity}`;
	const addedColumn = String.raw`(?<![\w.-])(?<entity>${entityName})\.(?<name>${WORD})(?: of type (?<type>${WORD}))?`;
	const addField = String.raw`add (?:an?|the) (?:(?<before>${WORD}) (?:field|column)|(?:field|column) (?:(?:named|called) )?(?<after>${WORD}))(?: of type (?<type>${WORD}))? to (?<entity>${entity})`;
	const column = wholeName(
		String.raw`(?:(?<owner>${entityName})\.(?<named>${namePattern(...fields)})|(?<bare>${namePattern(...fields)}) (?:in|on|of) (?:the )?(?<table>${entityName}))`,
	);
	const unnamed = (form: string) => form.replaceAll(/\?<\w+>/gu, "?:");
	const addColumns = `add (?:the (?:fields|columns) )?(?<columns>${listOf(unnamed(addedColumn))})`;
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
	const article = "(?:(?:an?|the|one) )?";
	const diagramNoun = String.raw`(?:er diagram|erd|entity[\s-]relationship diagram|(?:database )?schema|diagram)`;
	const labeled = `(?: (?:labell?ed|called|named) ${WORD})?`;
	const relationship = `relationship${labeled}(?: (?:from|between) ${entity} (?:to|and) ${entity}${labeled})?`;
	const markers = String.raw`(?:${MARKER}\s*){1,4}`;
	const reference = String.raw`(?:\s+(?:to|referencing)\s+(?:${field}|${entity}))?`;
	const keepForeignKey = `(?:keep|leave|preserve|retain) (?:it|${anyColumn}) (?:as )?(?:an?|the) (?:unique )?(?:foreign key|fk)${reference}`;
	const roles = String.raw`${MARKER}(?:\s+(?:and ${article})?${MARKER})*`;
	const listedColumn = String.raw`${article}${field}(?:\s+\(?${markers}\)?${reference}|\s+as ${ITS} ${roles}${reference})?`;
	const linked = (link: string) =>
		oneOf(
			`${column} ${link} (?:both )?${ITS} (?<marks>${roles})${reference}`,
			String.raw`(?<held>${field}) ${link} (?:both )?(?<holder>${entityName})['’]s? (?:(?:sole|only|single) )?(?<heldMarks>${roles})${reference}`,
		);
	const listedEntity = String.raw`${entity}(?:\s*\(${listOf(String.raw`${field}(?:\s+${markers})?`)}\))?`;
	const entities = `(?:(?:exactly|only) )?(?:the (?:entities|tables) )?${listOf(listedEntity)}`;
	const draw = `(?:draw|create|make|build|sketch|show) (?:me )?${oneOf(
		`${article}${diagramNoun}(?: (?:of|for|with|showing) ${oneOf(`${article}${relationship}`, entities)})?`,
		`${article}${relationship}`,
		entities,
	)}(?: with these cardinalities)?`;
	const lead = oneOf(
		`(?:change|update|make|set|fix) (?:only )?(?:it|this|the (?:(?:${label}|${WORD}) )?(?:relationship|diagram)) so(?: that)?`,
		"(?:change|update|set|fix) (?:both|all|the|these) relationships(?: so(?: that)?)?",
		"make sure(?: that)?",
		"ensure(?: that)?",
		`${draw} (?:where|with|so that)`,
		HEADING,
	);
	const listedLabel = String.raw`(?<=(?:,|\b(?:keep|leave|preserve|retain|and))\s+)${label}(?=\s*(?:$|[,.;!]|(?:and|unchanged|the\s+same|as)\b))`;
	const kept = `(?:both|all|two|three|four|five|every|everything|else|other|the|rest|its|their|and|of|or|existing|(?:foreign|primary) keys?|${keptUnique}|diagram|label|relationship|(?:entity |field )?names|${WORD} label|${label} relationship|${listedLabel}|${PARTS}|${entity})`;
	const keptThings = `${kept}(?:,? (?:as well as )?${kept}){0,12}`;
	const renamed = String.raw`(?!${entity})${WORD}`;
	const keepRequests = [
		`(?:do not|don't) add (?:any )?(?:other|more|extra|new) ${PARTS}(?:(?:,? (?:or|and)|,) ${PARTS})*`,
		String.raw`(?:keep|leave|preserve|retain) ${keptThings}(?: (?:unchanged|the same|as (?:is|they are))(?:(?:,? as well as|,(?: and)?) ${keptThings})?)?`,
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
		`(?:remove|delete) the ${WORD} (?:field|column) from ${entity}`,
		unnamed(addField),
		unnamed(addColumns),
		removeUnique,
		`(?:label|name|call) (?:it|the relationships?) (?:as )?(?:${listOf(label)}|${renamed})`,
		`add (?:an?|the) ${entity} (?:entity|table)`,
		`${HEADING}:?`,
	];
	const whole = (form: string, ending: string) =>
		new RegExp(`^${POLITE}${spaced(form)}${ending}$`, "iu");
	const several = (forms: readonly string[]) =>
		String.raw`${oneOf(...forms)}(?:,? (?:and|then) ${oneOf(...forms)})*`;
	return {
		entity,
		isAboutKeys: keySentenceTest(entityName, field),
		isAboutNonunique: keySentenceTest(entityName, field, NULLABILITY_WORDS),
		table: new RegExp(entity, "giu"),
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
		isLabelOf: (verb: string, subject: string, object: string) =>
			diagram.relationships.some(({ from, to, label: of }) => {
				const form = labelVerb(of);
				return (
					form !== undefined &&
					new RegExp(`^${form}$`, "iu").test(verb) &&
					[from, to].every((end) => {
						const joined = entityAt(diagram, end);
						const isJoined = new RegExp(`^${joined ? entityPattern(joined) : "(?!)"}$`, "iu");
						return isJoined.test(subject) || isJoined.test(object);
					})
				);
			}),
		request: whole(several(requests), "[.;!?]*"),
		keepRequest: whole(several(keepRequests), "[.;!]*"),
		statements: whole(
			String.raw`(?:${lead}:? )?${unnamed(statement)}(?:(?:\s*,\s*|\s+)(?:(?:and|but|while|whereas) )?${unnamed(statement)})*`,
			"[.;!]*",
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
			spaced(String.raw`(?<=^${POLITE}|\b(?:and|then) )${addField}(?=[\s.,;!]|$)`),
			"giu",
		),
		addedColumns: new RegExp(
			spaced(String.raw`(?<=^${POLITE}|\b(?:and|then) )${addColumns}(?=[\s.,;!]|$)`),
			"giu",
		),
		addedColumn: new RegExp(spaced(addedColumn), "giu"),
		compound: new RegExp(
			String.raw`(?<subjects>${listOf(String.raw`(?:each|every)\s+${entity}`)})\s+(?<verb>${unnamed(`${adverbs}${verb}`)})\s+(?<objects>${listOf(counted)})`,
			"giu",
		),
		subject: new RegExp(String.raw`(?:each|every)\s+${entity}`, "giu"),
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
		keepsForeignKey: new RegExp(spaced(String.raw`\b${keepForeignKey}`), "iu"),
		statement: new RegExp(
			String.raw`${statement}(?=\s*(?:$|[,.;!]|(?:and|but|while|whereas)\b))`,
			"giu",
		),
	};
}

interface Statement {
	readonly subject: string;
	readonly object: string;
	readonly cardinality: ErCardinality;
	readonly marked: boolean;
}

/** Writes "each A and each B has one C and one D" out as one statement for each pair. */
const separateStatements = (sentence: string, forms: ReturnType<typeof sentenceForms>) =>
	sentence.replaceAll(forms.compound, (whole) => {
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
	written: string,
	forms: ReturnType<typeof sentenceForms>,
): readonly Statement[] | undefined {
	if (written.length > MAX_SENTENCE_LENGTH) return undefined;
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
	if (!forms.statements.test(sentence))
		return forms.request.test(sentence) || forms.isAboutKeys(sentence) ? [] : undefined;
	const statements = [...sentence.matchAll(forms.statement)].map(({ groups }) => {
		const { subject = "", object = "", may, one, optional, oneOrMany, zeroOrMany } = groups ?? {};
		const cardinality = one
			? "one"
			: optional
				? "zero-or-one"
				: oneOrMany
					? "one-or-many"
					: zeroOrMany
						? "zero-or-many"
						: "many";
		return {
			subject,
			object,
			cardinality,
			marked: false,
			unclear:
				Boolean(may && (one || oneOrMany)) ||
				(groups?.["labelVerb"] !== undefined &&
					!forms.isLabelOf(groups["labelVerb"], subject, object)),
		} as const;
	});
	// "may have exactly one" can mean either, and a label's verb speaks only for its own relationship.
	return statements.some(({ unclear }) => unclear) ? undefined : statements;
}

/** The latest stated cardinality at each end. Markers win over counts in one message; a message that is unreadable or disagrees with itself resets both. */
function endsStated(
	messages: readonly (readonly Statement[] | undefined)[],
	from: ErEntity,
	to: ErEntity,
): EndCardinalities {
	const names = (entity: ErEntity) => new RegExp(`^${entityPattern(entity)}$`, "iu");
	const [isFrom, isTo] = [names(from), names(to)];
	return messages.reduce<EndCardinalities>((earlier, statements) => {
		if (!statements) return {};
		const ends: EndCardinalities = {};
		const isAt = { from: isFrom, to: isTo };
		const pair = (["from", "to"] as const).flatMap((end) =>
			statements
				.filter(
					({ subject, object }) =>
						isAt[end].test(object) && isAt[end === "from" ? "to" : "from"].test(subject),
				)
				.map(({ cardinality, marked }) => ({ end, cardinality, marked })),
		);
		const marks = pair.filter(({ marked }) => marked);
		for (const { end, cardinality } of marks.length > 0 ? marks : pair) {
			if (ends[end] !== undefined && ends[end] !== cardinality) return {};
			ends[end] = cardinality;
		}
		return { ...earlier, ...ends };
	}, {});
}

/** What each message states; undefined for one with any sentence that cannot be read. */
function readMessages(messages: readonly string[], diagram: ErDiagram) {
	const forms = sentenceForms(diagram);
	return messages.map((message) => {
		const sentences = sentencesIn(message, forms.entity);
		const marksEnds = sentences.some((text) => forms.markedPair.test(text));
		const read = sentences.map((text) =>
			marksEnds && forms.prefersMarks.test(text) ? [] : statementsIn(text, forms),
		);
		return read.includes(undefined) ? undefined : read.flatMap((statements) => statements ?? []);
	});
}

const ASKS_FOR_WORDS =
	/\?\s*$|\b(?:explain|describe|tell|write|give|list|suggest|recommend|compare|summari[sz]e|answer|provide|mention|what|why|how)\b/iu;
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

/** The columns a clause names with their table, without those a foreign key in it points to. */
function columnsNamed(
	clause: string,
	diagram: ErDiagram,
	forms: ReturnType<typeof sentenceForms>,
): readonly NamedColumn[] {
	return [...clause.replaceAll(forms.referencedColumn, "").matchAll(forms.column)].flatMap(
		({ groups }) => {
			const entity = diagram.entities.find((candidate) =>
				new RegExp(`^${entityPattern(candidate)}$`, "iu").test(
					groups?.["owner"] ?? groups?.["table"] ?? "",
				),
			);
			const field = entity?.fields.find(({ name }) =>
				new RegExp(`^${namePattern(name)}$`, "iu").test(
					groups?.["named"] ?? groups?.["bare"] ?? "",
				),
			);
			return entity && field ? [{ entity, field }] : [];
		},
	);
}

/** The clauses of a sentence that say a key is not unique, or none when the sentence may not mean it. */
function nonuniqueClauses(sentence: string, forms: ReturnType<typeof sentenceForms>): string[] {
	if (sentence.length > MAX_SENTENCE_LENGTH || CONDITIONS.test(sentence)) return [];
	const plain = withNonunique(sentence)
		.replaceAll(CAN_BE_NULL, "is nullable")
		.replaceAll(NOT_NULL, "required");
	if (!NONUNIQUE.test(plain)) return [];
	const clauses = plain.split(forms.clauseStart).reduce<string[]>((done, part) => {
		const last = done.at(-1);
		// "Both A.x and B.x are nonunique" is one clause.
		const isOpen =
			/\.[\w-]+$/u.test(last ?? "") &&
			!/\b(?:is|are|as|has|have|must|should|to|keep|leave|preserve|retain)\b/iu.test(last ?? "");
		return isOpen ? [...done.slice(0, -1), `${last} and ${part.trim()}`] : [...done, part.trim()];
	}, []);
	return clauses.filter(
		(clause, index) =>
			NONUNIQUE.test(clause) &&
			forms.isAboutNonunique(clause) &&
			clauses
				.slice(0, index)
				.every(
					(earlier) =>
						forms.startsRequestOrColumn.test(`${earlier} `) &&
						!/\b(?:not|never)$|n['’]t$/iu.test(earlier),
				),
	);
}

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
		return inTables.length > 0 ? inTables : sameName;
	};
	/** The keys a clause such as "it is nonunique" or "both are nonunique" speaks about. */
	const keysMeant = (clause: string, sentenceBefore: string) => {
		const named = keysIn(clause);
		if (named.length > 0) return named;
		if (/\b(?:all|every|each)\b/iu.test(clause)) return foreignKeys;
		const count = /\bboth\b/iu.test(clause) ? 2 : 1;
		const before = keysIn(sentenceBefore).filter(({ field }) => field.fk);
		return [before, foreignKeys].find((keys) => keys.length === count) ?? [];
	};
	return messages
		.slice(read.slice(0, -1).lastIndexOf(undefined) + 1)
		.map((message) => sentencesIn(message, forms.entity))
		.flatMap((sentences) =>
			sentences.map((text, index) => ({ text, before: sentences[index - 1] ?? "" })),
		)
		.reduce<readonly NamedColumn[]>((earlier, { text, before }) => {
			const clauses = nonuniqueClauses(text, forms);
			if (clauses.length > 0)
				return [...earlier, ...clauses.flatMap((clause) => keysMeant(clause, before))];
			// An unread "That was the old model." may take back what was said before it.
			if (!statementsIn(text, forms))
				return /^(?:that|this|it|they|these|those)\b/iu.test(text) ? [] : earlier;
			const unique = uniqueClauses(text)
				.filter(({ asksTo }) => asksTo !== "remove")
				.flatMap(({ clause }) => columnsNamed(clause, diagram, forms));
			return earlier.filter(({ field }) => !unique.some((column) => column.field === field));
		}, []);
}

/** What the user said that the reply to an accepted diagram must answer or compare with it. */
export function readRequest(messages: readonly string[], diagram: ErDiagram) {
	const forms = sentenceForms(diagram);
	const read = readMessages(messages, diagram);
	const sentences = sentencesIn(messages.at(-1) ?? "", forms.entity).map((text) => ({
		text,
		statements: statementsIn(text, forms),
	}));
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
	return {
		asks,
		addedFields,
		isSpecific:
			addedFields.length > 0 ||
			sentences.some(
				({ text, statements }) =>
					(statements && statements.length > 0) || forms.keepRequest.test(text),
			),
		asksForMore: unread.some((text) => !ASKS_FOR_WORDS.test(text) && !ABOUT_MARKS.test(text)),
		endsOf: (relationship: Pick<ErRelationship, "from" | "to">) => {
			const [from, to] = [entityAt(diagram, relationship.from), entityAt(diagram, relationship.to)];
			const stated = (statements: typeof read, marked?: boolean) =>
				from && to
					? endsStated(
							statements.map((message) =>
								message?.filter((statement) => marked === undefined || statement.marked === marked),
							),
							from,
							to,
						)
					: {};
			return {
				counts: stated([...read.slice(0, -1), latest], false),
				newMarks: stated([latest], true),
				ends: stated(read),
			};
		},
		uniqueKeys: sentences
			.filter(({ statements }) => statements)
			.flatMap(({ text }) => uniqueClauses(text))
			.flatMap(({ clause, asksTo }) =>
				columnsNamed(clause, diagram, forms).map((column) => ({ ...column, asksTo })),
			),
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

/** What the user wrote about a column being empty, however the sentence is worded. */
function nullabilityStated(messages: readonly string[], column: string) {
	const name = columnPattern(column);
	const near = (marker: string) => `${name}.{0,200}${marker}|${marker}.{0,200}${name}`;
	const neverNull = new RegExp(
		String.raw`${near(String.raw`\b(?:not[\s_-]+null|non-?null)`)}|${name}(?:\s+(?!and\b)[\w()]+){0,4}?\s+\(?(?:pk\b|primary\s+key)|primary\s+key\s*\([^)]{0,200}${name}`,
		"iu",
	);
	const nullable = new RegExp(near(String.raw`\bnullable\b`), "iu");
	const lines = linesOf(messages);
	return {
		neverNull: lines.some((line) => neverNull.test(line)),
		nullable: lines.some((line) => nullable.test(line)),
	};
}

export const isPlural = (cardinality: ErCardinality) =>
	cardinality !== "one" && cardinality !== "zero-or-one";

/** Whether a drawn cardinality is what the user stated. A plain "many" does not say which kind. */
export const allows = (stated: ErCardinality, drawn: ErCardinality) =>
	stated === drawn || (stated === "many" && isPlural(drawn));

/** Whether two rows of the entity can never hold the same value in this column. */
export const isUniqueColumn = (entity: ErEntity, field: ErField) =>
	field.unique === true || (field.pk === true && entity.fields.filter(({ pk }) => pk).length === 1);

function asksForUnique(messages: readonly string[], column: string): boolean {
	const name = new RegExp(columnPattern(column), "iu");
	return linesOf(messages)
		.flatMap(uniqueClauses)
		.some(({ clause, asksTo }) => asksTo === "add" && name.test(clause));
}

/**
 * Whether the key at one end rules out what the user stated at that end or at the other. A unique
 * key left from an earlier turn does not rule out a count the user stated after it.
 */
function keyContradicts(
	messages: readonly string[],
	countedInMessage: number,
	holder: ErEntity,
	end: string,
	atHolder: ErCardinality,
	atReferenced: ErCardinality,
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
		return atReferenced === "one"
			? column.nullable || stated.nullable
			: column.pk || stated.neverNull;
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
	return ({ from, to, fromCardinality, toCardinality }) => {
		const [fromEntity, toEntity] = [entityAt(diagram, from), entityAt(diagram, to)];
		if (!fromEntity || !toEntity || fromEntity === toEntity) return undefined;
		const parallel = diagram.relationships.filter((other) => {
			const ends = [entityAt(diagram, other.from), entityAt(diagram, other.to)];
			return ends.includes(fromEntity) && ends.includes(toEntity);
		});
		if (parallel.length > 1) return undefined;
		read ??= readMessages(messages, diagram);
		const stated = endsStated(read, fromEntity, toEntity);
		const lastCounted = (end: "from" | "to") =>
			read?.findLastIndex((message) => endsStated([message], fromEntity, toEntity)[end]) ?? -1;
		if (
			!stated.from ||
			!stated.to ||
			keyContradicts(messages, lastCounted("from"), fromEntity, from, stated.from, stated.to) ||
			keyContradicts(messages, lastCounted("to"), toEntity, to, stated.to, stated.from)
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

/**
 * The diagram with the cardinalities the latest message gives its relationships, or undefined when
 * that message asks for anything else or leaves a relationship, an end or a value open.
 */
export function withStatedCardinalities(
	messages: readonly string[],
	diagram: ErDiagram,
): ErDiagram | undefined {
	const forms = sentenceForms(diagram);
	const sentences = sentencesIn(messages.at(-1) ?? "", forms.entity).map((text) => ({
		text,
		statements: statementsIn(text, forms),
	}));
	const asksForMore = sentences.some(
		({ text, statements }) =>
			!statements || (statements.length === 0 && !forms.keepRequest.test(text)),
	);
	const statements = sentences.flatMap((sentence) => sentence.statements ?? []);
	if (asksForMore || statements.length === 0) return undefined;
	if (statements.some(({ cardinality }) => cardinality === "many")) return undefined;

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
		const ends = endsStated([statements], from, to);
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

interface StatedKey {
	readonly entity: ErEntity;
	readonly field: ErField;
	readonly primary: boolean;
	readonly foreign: boolean;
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
					forms.isAboutKeys(text) &&
					(!NONUNIQUE.test(withNonunique(text)) || /\b(?:primary|pk|composite)\b/iu.test(text)),
			),
	);
	const isNamed = (name: string, pattern: string) => new RegExp(`^${pattern}$`, "iu").test(name);
	const keysOf = (entities: readonly ErEntity[], column: string, marks: string) =>
		entities.flatMap((entity) =>
			entity.fields
				.filter((field) => isNamed(column.split(".").at(-1) ?? "", namePattern(field.name)))
				.map((field) => ({
					entity,
					field,
					primary: /\b(?:pk|primary\s+key)\b/iu.test(marks),
					foreign: /\b(?:fk|foreign\s+key)\b/iu.test(marks),
				})),
		);
	return messages
		.slice(lastUnread + 1)
		.flatMap((message) => sentencesIn(message, forms.entity))
		.flatMap((text) => {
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
		});
}
