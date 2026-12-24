import { withOutlineAsRequestedShape } from "@sketchi/diagrams/families/flowchart/document/requested-shape-names";
import { slug, withMissingIds } from "@sketchi/diagrams/ids";
import { isDiagramIconSlug, SKETCHI_DIAGRAM_STYLE } from "@sketchi/drawing";
import { Array as Arr, Predicate, Result, Schema, SchemaIssue } from "effect";
import { ClassDiagram } from "@sketchi/diagrams/families/class/document/class-schemas";
import { resolveClassShorthand } from "@sketchi/diagrams/families/class/document/resolve-shorthand";
import { validateClassDiagram } from "@sketchi/diagrams/families/class/document/validation";
import {
	ErDiagram,
	resolveErShorthand,
	validateErDiagram,
} from "@sketchi/diagrams/families/er/document";
import {
	decodeFlowchartDocument,
	flowchartNodeDetails,
	type FlowchartDocument,
} from "@sketchi/diagrams/families/flowchart/document/document-schemas";
import { flowchartDiagramFromDocument } from "@sketchi/diagrams/families/flowchart/document/diagram-from-document";
import { resolveFlowchartReferences } from "@sketchi/diagrams/families/flowchart/document/references";
import {
	FlowchartNodeShapeSchema,
	FlowchartZoneKindSchema,
} from "@sketchi/diagrams/families/flowchart/document/diagram-schemas";
import {
	applyFlowchartEdits,
	decodeFlowchartEdits,
	type FlowchartEdit,
} from "@sketchi/diagrams/families/flowchart/edits";
import {
	drawnAsRequested,
	NO_EXIT_ISSUE,
	requestedWorkflow,
	SUBSTITUTE_ISSUE,
} from "@sketchi/diagrams/families/flowchart/coverage/requested-workflow";
import { FLOWCHART_RULES } from "@sketchi/diagrams/families/flowchart/rules";
import { parseMindmap } from "@sketchi/diagrams/families/mindmap/document";
import {
	SequenceDiagram,
	validateSequenceDiagram,
} from "@sketchi/diagrams/families/sequence/document";
import {
	getStateMachineDefaultWarnings,
	splitContinuingFinalStates,
	StateMachineDiagram,
	validateStateMachineDiagram,
	type StateMachineDefaultWarning,
} from "@sketchi/diagrams/families/state-machine/document";
import {
	families,
	familyForType,
	type CanonicalDiagram,
	type CanonicalValidationError,
} from "@sketchi/diagrams/family-registry";

import {
	DiagramGenerationTypeSchema,
	GeneratedDiagramResponse,
	modelTitleOrFallback,
} from "./answer-envelope";
import type { DiagramGenerationCandidate, DiagramGenerationRequest } from "./generation-request";
import { placeNodeLogos, type OfferedLogo } from "./offered-logos";

import { repeatedJsonKeys } from "./repeated-json-keys";
import {
	type DiagramStyle,
	flowchartStylesAsNodeColors,
	generatedStyles,
} from "./requested-styles";

export function extractJsonObject(text: string): unknown {
	try {
		return JSON.parse(text);
	} catch {
		const firstBrace = text.indexOf("{");
		if (firstBrace === -1) {
			throw new Error("Model output did not contain a JSON object.");
		}
		let depth = 0;
		let escaped = false;
		let inString = false;
		for (let index = firstBrace; index < text.length; index += 1) {
			const character = text[index];
			if (inString) {
				if (escaped) escaped = false;
				else if (character === "\\") escaped = true;
				else if (character === '"') inString = false;
				continue;
			}
			if (character === '"') inString = true;
			else if (character === "{") depth += 1;
			else if (character === "}") {
				depth -= 1;
				if (depth === 0) return JSON.parse(text.slice(firstBrace, index + 1));
			}
		}
		throw new Error("Model output did not contain one complete JSON object.");
	}
}

function objectValue(value: unknown, key: string): unknown {
	return Predicate.isObject(value) ? value[key] : undefined;
}

function withSketchiDiagramStyle(input: unknown): unknown {
	return Predicate.isObject(input) ? { ...input, style: { ...SKETCHI_DIAGRAM_STYLE } } : input;
}

function sanitizeGeneratedNodeIcons(
	nodes: unknown,
	diagnostics: string[],
	noun: "node" | "participant" = "node",
): unknown {
	if (!Array.isArray(nodes)) return nodes;
	return nodes.map((node) => {
		if (!Predicate.isObject(node) || node["icon"] === undefined) return node;
		const { icon, ...withoutIcon } = node;
		const raw = objectValue(icon, "slug");
		const slug = typeof raw === "string" ? raw.trim().toLowerCase() : "";
		if (isDiagramIconSlug(slug)) return { ...withoutIcon, icon: { slug } };
		diagnostics.push(
			`icon_dropped: ${noun} "${String(node["id"])}" icon ${JSON.stringify(raw ?? icon)} is not a catalog slug; the ${noun} renders without a logo.`,
		);
		return withoutIcon;
	});
}

function withKnownShape(id: string, authored: unknown, diagnostics: string[]): unknown {
	const node = withOutlineAsRequestedShape(authored);
	if (!Predicate.isObject(node) || node["shape"] === undefined) return node;
	if (node["shape"] === "diamond" || Schema.is(FlowchartNodeShapeSchema)(node["shape"]))
		return node;
	const { shape, ...withoutShape } = node;
	diagnostics.push(
		`shape_dropped: node "${id}" shape ${JSON.stringify(shape)} is not a Sketchi shape; the node draws plain.`,
	);
	return withoutShape;
}

function withKnownGroupKind(id: string, group: unknown, diagnostics: string[]): unknown {
	if (
		!Predicate.isObject(group) ||
		group["kind"] === undefined ||
		Schema.is(FlowchartZoneKindSchema)(group["kind"])
	)
		return group;
	const { kind, ...plain } = group;
	diagnostics.push(
		`group_kind_dropped: group "${id}" kind ${JSON.stringify(kind)} is not a zone kind; the group draws plain.`,
	);
	return plain;
}

function withoutStrayCopies(
	input: Record<string, unknown>,
	diagnostics: string[],
): Record<string, unknown> {
	const nodes = input["nodes"];
	const edges = input["edges"];
	if (!Predicate.isObject(nodes) || !Array.isArray(edges)) return input;
	const ends = new Set(
		edges.flatMap((edge) =>
			Array.isArray(edge)
				? edge.slice(0, 2).flatMap((end) => (Array.isArray(end) ? end : [end]))
				: [],
		),
	);
	const labelOf = (node: unknown) =>
		(typeof node === "string"
			? node
			: Predicate.isObject(node) && typeof node["label"] === "string"
				? node["label"]
				: ""
		)
			.trim()
			.toLowerCase();
	const drawn = new Set(
		Object.entries(nodes).flatMap(([id, node]) => (ends.has(id) ? [labelOf(node)] : [])),
	);
	const stray = Object.entries(nodes).flatMap(([id, node]) =>
		!ends.has(id) && labelOf(node) && drawn.has(labelOf(node)) ? [id] : [],
	);
	if (stray.length === 0) return input;
	for (const id of stray)
		diagnostics.push(
			`node_dropped: node "${id}" repeats another node's label and no edge reaches it.`,
		);
	const groups = input["groups"];
	return {
		...input,
		nodes: Object.fromEntries(Object.entries(nodes).filter(([id]) => !stray.includes(id))),
		...(Predicate.isObject(groups)
			? {
					groups: Object.fromEntries(
						Object.entries(groups).map(([id, group]) => [
							id,
							Predicate.isObject(group) && Array.isArray(group["contains"])
								? {
										...group,
										contains: group["contains"].filter(
											(member) => typeof member !== "string" || !stray.includes(member),
										),
									}
								: group,
						]),
					),
				}
			: {}),
	};
}

function parseGeneratedFlowchart(
	input: Record<string, unknown>,
	repeated: readonly string[],
	diagnostics: string[],
): CandidateParseResult {
	const repeats = repeated.flatMap((path) => {
		const match = /^diagram\.(nodes|groups|lanes)\.([^.[\]]+)$/u.exec(path);
		return match?.[1] && match[2] !== undefined ? [{ kind: match[1], id: match[2] }] : [];
	});
	if (repeats.length > 0) {
		const noun = { nodes: "node", groups: "group", lanes: "lane" } as const;
		return {
			diagnostics: repeats.map(({ kind, id }) => {
				const name = noun[kind as keyof typeof noun];
				return `flowchart.duplicate_${name}_id: ${kind} repeats the id "${id}", and JSON keeps only the last one. Hint: Give each ${name} its own id.`;
			}),
			error: "Generated flowchart repeats an id.",
			success: false,
		};
	}
	const { type: _type, style: _style, ...fields } = withoutStrayCopies(input, diagnostics);
	const nodes = fields["nodes"];
	const groups = fields["groups"];
	const edges = fields["edges"];
	if (Array.isArray(nodes) || (Array.isArray(edges) && edges.some(Predicate.isObject))) {
		const diagnostic = `flowchart.invalid_type: nodes map each id to its label, and each edge is a list, not an object. Hint: ${FLOWCHART_RULES.documentShape}`;
		return { diagnostics: [diagnostic], error: diagnostic, success: false };
	}
	const decoded = decodeFlowchartDocument({
		...fields,
		...(Predicate.isObject(groups)
			? {
					groups: Object.fromEntries(
						Object.entries(groups).map(([id, group]) => [
							id,
							withKnownGroupKind(id, group, diagnostics),
						]),
					),
				}
			: {}),
		...(Predicate.isObject(nodes)
			? {
					nodes: Object.fromEntries(
						Object.entries(nodes).map(([id, node]) => [id, withKnownShape(id, node, diagnostics)]),
					),
				}
			: {}),
	});
	if (Result.isFailure(decoded)) {
		const schemaDiagnostics = schemaIssueFormatter(decoded.failure.issue).issues.map(
			schemaIssueDiagnostic,
		);
		return {
			diagnostics: schemaDiagnostics,
			error: schemaDiagnostics[0] ?? "Generated flowchart schema validation failed.",
			success: false,
		};
	}
	return drawnFlowchart(decoded.success, diagnostics);
}

function drawnFlowchart(
	input: FlowchartDocument,
	diagnostics: readonly string[] = [],
): CandidateParseResult {
	const { document, notes } = resolveFlowchartReferences(input);
	const buildNotes = [...diagnostics, ...notes.map((note) => `reference_resolved: ${note}`)];
	const nodeIcons = new Map(
		Object.entries(document.nodes).flatMap(([id, node]) => {
			const authored = flowchartNodeDetails(node).icon;
			const icon = typeof authored === "string" ? authored.trim().toLowerCase() : undefined;
			return icon && isDiagramIconSlug(icon) ? [[id, icon] as const] : [];
		}),
	);
	const built = flowchartDiagramFromDocument(document, { nodeIcons });
	if (!built.ok) {
		return {
			diagnostics: built.issues.map(
				(entry) => `flowchart.${entry.code}: ${entry.message} Hint: ${entry.hint}`,
			),
			error: built.issues[0]?.message ?? "Generated flowchart is not a valid graph.",
			success: false,
		};
	}
	return {
		diagram: built.diagram,
		flowchart: document,
		success: true,
		...(buildNotes.length > 0 ? { diagnostics: buildNotes } : {}),
	};
}

function normalizeGeneratedSequenceInput(input: unknown, diagnostics: string[]): unknown {
	const styled = withSketchiDiagramStyle(input);
	if (!Predicate.isObject(styled)) return styled;
	return {
		...styled,
		participants: sanitizeGeneratedNodeIcons(styled["participants"], diagnostics, "participant"),
	};
}

function normalizeGeneratedStateMachineInput(input: unknown): unknown {
	const styled = splitContinuingFinalStates(withSketchiDiagramStyle(input));
	if (!Predicate.isObject(styled) || !Array.isArray(styled["transitions"])) return styled;
	const cleaned = styled["transitions"].map((transition) =>
		Predicate.isObject(transition)
			? Object.fromEntries(
					Object.entries(transition).filter(
						([key, value]) =>
							!(
								["event", "guard", "action"].includes(key) &&
								typeof value === "string" &&
								!value.trim()
							),
					),
				)
			: transition,
	);
	return {
		...styled,
		transitions: withMissingIds(
			cleaned,
			(transition) => `${String(transition["source"])}-${String(transition["target"])}`,
		),
	};
}

function normalizeGeneratedErInput(input: unknown): unknown {
	const resolved = resolveErShorthand(withSketchiDiagramStyle(input));
	if (!Predicate.isObject(resolved)) return resolved;
	const { entities, relationships } = resolved;
	return {
		...resolved,
		...(Array.isArray(entities) && {
			entities: entities.map((entity) =>
				Predicate.isObject(entity) && Array.isArray(entity["fields"])
					? {
							...entity,
							fields: entity["fields"].map((field) => {
								if (!Predicate.isObject(field) || field["pk"] !== true) return field;
								const { nullable: _, ...key } = field;
								return key;
							}),
						}
					: entity,
			),
		}),
		...(Array.isArray(relationships) && {
			relationships: withMissingIds(relationships, (relationship) =>
				`${String(relationship["from"])}-${String(relationship["to"])}`.replace(/[^\w-]+/gu, "-"),
			),
		}),
	};
}

function normalizeGeneratedClassInput(input: unknown): unknown {
	const resolved = resolveClassShorthand(withSketchiDiagramStyle(input));
	if (!Predicate.isObject(resolved) || !Array.isArray(resolved["relationships"])) return resolved;
	return {
		...resolved,
		relationships: withMissingIds(resolved["relationships"], (relationship) =>
			`${String(relationship["from"])}-${String(relationship["kind"])}-${String(relationship["to"])}`.replace(
				/[^\w-]+/gu,
				"-",
			),
		),
	};
}

function firstString(values: readonly unknown[]): string | undefined {
	return values.find((value): value is string => typeof value === "string");
}

export function responseErrorDiagnostic(raw: unknown): string | undefined {
	const error = objectValue(raw, "error");
	const errors = objectValue(raw, "errors");
	const text = objectValue(raw, "text");
	const nestedErrorMessage = objectValue(error, "message");
	const firstErrorMessage = Array.isArray(errors) ? objectValue(errors[0], "message") : undefined;
	const message = firstString([
		objectValue(raw, "message"),
		nestedErrorMessage,
		firstErrorMessage,
		typeof error === "string" ? error : undefined,
		typeof text === "string" ? text : undefined,
	]);

	if (!message) {
		return undefined;
	}

	return message.length > 280 ? `${message.slice(0, 277)}...` : message;
}

interface CandidateParseFailure {
	readonly diagnostics: readonly string[];
	readonly error: string;
	readonly success: false;
}

interface CandidateParseSuccess {
	readonly styles?: DiagramStyle[];
	readonly warnings?: StateMachineDefaultWarning[];
	readonly diagnostics?: readonly string[];
	readonly diagram: CanonicalDiagram;
	readonly flowchart?: FlowchartDocument;
	readonly edits?: readonly FlowchartEdit[];
	readonly success: true;
}

type CandidateParseResult = CandidateParseFailure | CandidateParseSuccess;

const schemaIssueFormatter = SchemaIssue.makeFormatterStandardSchemaV1();

function schemaIssueDiagnostic(issue: {
	readonly message: string;
	readonly path?: readonly (PropertyKey | { readonly key: PropertyKey })[] | undefined;
}): string {
	const segments = (issue.path ?? []).map((segment) =>
		typeof segment === "object" ? segment.key : segment,
	);
	const path = segments.length > 0 ? segments.map(String).join(".") : "diagram";
	return `schema_error at ${path}: ${issue.message}`;
}

function schemaFailure(error: Schema.SchemaError): CandidateParseFailure {
	const diagnostics = schemaIssueFormatter(error.issue).issues.map(schemaIssueDiagnostic);
	return {
		diagnostics,
		error: diagnostics[0] ?? "Generated diagram schema validation failed.",
		success: false,
	};
}

function diagramValidationFailure(
	error: CanonicalValidationError | Schema.SchemaError,
): CandidateParseFailure {
	const generic = (error: { readonly message: string }): CandidateParseFailure => ({
		diagnostics: [`diagram_validation_error: ${error.message}`],
		error: error.message,
		success: false,
	});
	const family = (
		name: string,
		error: {
			readonly message: string;
			readonly issues: readonly {
				readonly code: string;
				readonly message: string;
				readonly hint: string;
			}[];
		},
	): CandidateParseFailure => ({
		diagnostics: Arr.map(
			error.issues,
			(entry) => `${name}.${entry.code}: ${entry.message} Hint: ${entry.hint}`,
		),
		error: error.message,
		success: false,
	});
	if (error._tag === "SchemaError" || error._tag === "FlowchartValidationError")
		return generic(error);
	if (error._tag === "MindmapInputError")
		return family("mindmap", { message: error.message, issues: [error] });
	const owner = families.find((candidate) => Schema.is(candidate.validationError)(error));
	return owner ? family(owner.type, error) : generic(error);
}

function idFromTitle(title: string): string {
	return slug(title, { maxLength: 60, normalize: "before-lowercase", trimEnd: true });
}

function parseFlowchartRevision(
	base: Readonly<Record<string, unknown>>,
	rawEdits: unknown,
): CandidateParseResult {
	const { type: _type, style: _style, ...spec } = base;
	const document = decodeFlowchartDocument(spec);
	if (Result.isFailure(document)) {
		const diagnostic = "revision_base_invalid: the current flowchart is not a flowchart document.";
		return { diagnostics: [diagnostic], error: diagnostic, success: false };
	}
	const notes: string[] = [];
	const keepingNull =
		(field: string, known: (id: string, value: unknown, diagnostics: string[]) => unknown) =>
		(id: string, value: unknown, diagnostics: string[]) =>
			Predicate.isObject(value) && value[field] === null ? value : known(id, value, diagnostics);
	const lenient = (
		values: unknown,
		known: (id: string, value: unknown, diagnostics: string[]) => unknown,
	) =>
		Predicate.isObject(values)
			? Object.fromEntries(
					Object.entries(values).map(([id, value]) => [id, known(id, value, notes)]),
				)
			: values;
	const edits = decodeFlowchartEdits(
		Array.isArray(rawEdits)
			? rawEdits.map((edit) =>
					Predicate.isObject(edit)
						? {
								...edit,
								...(edit["node"] === undefined
									? {}
									: { node: lenient(edit["node"], keepingNull("shape", withKnownShape)) }),
								...(edit["nodes"] === undefined
									? {}
									: { nodes: lenient(edit["nodes"], keepingNull("shape", withKnownShape)) }),
								...(edit["groups"] === undefined
									? {}
									: { groups: lenient(edit["groups"], keepingNull("kind", withKnownGroupKind)) }),
							}
						: edit,
				)
			: rawEdits,
	);
	if (Result.isFailure(edits)) {
		const diagnostics = schemaIssueFormatter(edits.failure.issue).issues.map(
			(issue) =>
				`edits_invalid: ${schemaIssueDiagnostic(issue).replace(/ at diagram:/u, " at edits:")}`,
		);
		return {
			diagnostics,
			error: diagnostics[0] ?? "Generated edits are invalid.",
			success: false,
		};
	}
	const applied = applyFlowchartEdits(document.success, edits.success);
	if (!applied.ok) {
		const diagnostics = applied.issues.map(
			(issue) => `flowchart.${issue.code} at ${issue.path}: ${issue.message} Hint: ${issue.hint}`,
		);
		return {
			diagnostics,
			error: applied.issues[0]?.message ?? "Generated edits do not apply.",
			success: false,
		};
	}
	const drawn = drawnFlowchart(applied.document, [
		...notes,
		...applied.notes.map((note) => `reference_resolved: ${note}`),
	]);
	return drawn.success ? { ...drawn, edits: edits.success } : drawn;
}

function parseCandidateDiagram(
	text: string,
	base?: Readonly<Record<string, unknown>>,
): CandidateParseResult {
	let extracted: unknown;
	try {
		extracted = extractJsonObject(text);
	} catch (error) {
		const message = error instanceof Error ? error.message : "Generated diagram parse failed.";
		return {
			diagnostics: [`json_parse_error: ${message}`],
			error: message,
			success: false,
		};
	}

	const response = Schema.decodeUnknownResult(GeneratedDiagramResponse)(extracted);
	if (Result.isFailure(response)) {
		const diagnostics = [`response_schema_error: ${String(response.failure)}`];
		return {
			diagnostics,
			error: diagnostics[0] ?? "Generated response schema validation failed.",
			success: false,
		};
	}

	const { diagram: rawDiagram, styles: rawStyles, title, edits: rawEdits } = response.success;
	if (rawDiagram === undefined && rawEdits !== undefined && base?.["type"] === "flowchart") {
		const revised = parseFlowchartRevision(base, rawEdits);
		if (!revised.success || rawStyles === undefined || !revised.flowchart) return revised;
		const styleDiagnostics: string[] = [];
		const moved = flowchartStylesAsNodeColors(
			revised.flowchart,
			generatedStyles(rawStyles, styleDiagnostics),
		);
		const drawn = drawnFlowchart(moved.document, [
			...(revised.diagnostics ?? []),
			...styleDiagnostics,
		]);
		return drawn.success
			? {
					...drawn,
					...(revised.edits ? { edits: revised.edits } : {}),
					...(moved.styles.length > 0 ? { styles: moved.styles } : {}),
				}
			: drawn;
	}
	if (!Predicate.isObject(rawDiagram)) {
		return {
			diagnostics: ["diagram_missing: the response must include one diagram object."],
			error: "Generated response omitted its diagram.",
			success: false,
		};
	}
	const type = rawDiagram["type"];
	if (!Schema.is(DiagramGenerationTypeSchema)(type)) {
		return {
			diagnostics: [
				`diagram_type_invalid: diagram.type ${JSON.stringify(type)} is not a Sketchi diagram type.`,
			],
			error: "Generated diagram has no supported type.",
			success: false,
		};
	}

	const id = typeof rawDiagram["id"] === "string" ? rawDiagram["id"] : "";
	const finalTitle = modelTitleOrFallback(title, id, type);
	const titledDiagram = {
		...rawDiagram,
		...(id.trim() ? {} : { id: idFromTitle(finalTitle) || type }),
		title: finalTitle,
	};

	const repairs: string[] = [];
	const warnings: StateMachineDefaultWarning[] = [];
	const overrides: Partial<Record<typeof type, () => CandidateParseResult>> = {
		flowchart: () => parseGeneratedFlowchart(titledDiagram, repeatedJsonKeys(text), repairs),
		mindmap: () =>
			Result.match(parseMindmap(withSketchiDiagramStyle(titledDiagram)), {
				onFailure: (error) =>
					error._tag === "SchemaError" ? schemaFailure(error) : diagramValidationFailure(error),
				onSuccess: (diagram) => ({ diagram, success: true }),
			}),
		"state-machine": () => {
			const result = decodeAndValidate(
				StateMachineDiagram,
				normalizeGeneratedStateMachineInput(titledDiagram),
				(diagram) => {
					warnings.push(...getStateMachineDefaultWarnings(diagram));
					return validateStateMachineDiagram(diagram);
				},
			);
			return result.success && warnings.length > 0 ? { ...result, warnings } : result;
		},
		er: () =>
			decodeAndValidate(ErDiagram, normalizeGeneratedErInput(titledDiagram), validateErDiagram),
		class: () =>
			decodeAndValidate(
				ClassDiagram,
				normalizeGeneratedClassInput(titledDiagram),
				validateClassDiagram,
			),
		sequence: () => {
			const result = decodeAndValidate(
				SequenceDiagram,
				normalizeGeneratedSequenceInput(titledDiagram, repairs),
				validateSequenceDiagram,
			);
			return result.success && repairs.length > 0 ? { ...result, diagnostics: repairs } : result;
		},
	};
	const parseFamily = (): CandidateParseResult => {
		const owner = familyForType(type);
		const prepared: Result.Result<unknown, CanonicalValidationError | Schema.SchemaError> =
			owner.prepare({
				spec: withSketchiDiagramStyle(titledDiagram),
			});
		if (Result.isFailure(prepared)) return diagramValidationFailure(prepared.failure);
		const request = prepared.success;
		return decodeAndValidate(
			owner.canonical.schema,
			Predicate.isObject(request) ? request["spec"] : undefined,
			owner.canonical.validate,
		);
	};
	const parsed = (overrides[type] ?? parseFamily)();
	if (!parsed.success || rawStyles === undefined) return parsed;
	const styleDiagnostics: string[] = [];
	const generated = generatedStyles(rawStyles, styleDiagnostics);
	if (parsed.flowchart && generated.length > 0) {
		const moved = flowchartStylesAsNodeColors(parsed.flowchart, generated);
		const drawn = drawnFlowchart(moved.document, parsed.diagnostics);
		if (drawn.success) {
			return {
				...drawn,
				...(moved.styles.length > 0 ? { styles: moved.styles } : {}),
				...(styleDiagnostics.length > 0
					? { diagnostics: [...(drawn.diagnostics ?? []), ...styleDiagnostics] }
					: {}),
			};
		}
	}
	const styles = generated;
	return {
		...parsed,
		...(styles.length > 0 ? { styles } : {}),
		...(styleDiagnostics.length > 0
			? { diagnostics: [...(parsed.diagnostics ?? []), ...styleDiagnostics] }
			: {}),
	};
}

function decodeAndValidate<S extends Schema.ConstraintDecoder<unknown>>(
	schema: S,
	input: unknown,
	validate: (
		decoded: S["Type"],
	) => Result.Result<CanonicalDiagram, CanonicalValidationError | Schema.SchemaError>,
): CandidateParseResult {
	const decoded = Schema.decodeUnknownResult(schema, { errors: "all" })(input);
	if (Result.isFailure(decoded)) return schemaFailure(decoded.failure);
	return Result.match(validate(decoded.success), {
		onFailure: diagramValidationFailure,
		onSuccess: (diagram) => ({ diagram, success: true }),
	});
}

// The CLI's export font has no arrows, so one "→" in a label would fail the whole PNG.
const ASCII_GLYPHS: ReadonlyArray<readonly [RegExp, string]> = [
	[/[→⟶➔➜➝➞➡]/gu, "->"],
	[/[←⟵⬅]/gu, "<-"],
	[/[↔⟷]/gu, "<->"],
	[/[⇒⟹]/gu, "=>"],
	[/[⇐⟸]/gu, "<="],
	[/[⇔⟺]/gu, "<=>"],
	[/≥/gu, ">="],
	[/≤/gu, "<="],
	[/≠/gu, "!="],
];

function withPlainGlyphs(text: string): string {
	return ASCII_GLYPHS.reduce((value, [glyph, ascii]) => value.replace(glyph, ascii), text);
}

export function candidateFromText(
	input: Omit<DiagramGenerationCandidate, "diagnostics" | "text"> & {
		diagnostics?: string[];
		text: string;
	},
	base?: Readonly<Record<string, unknown>>,
): DiagramGenerationCandidate {
	const diagnostics = [...(input.diagnostics ?? [])];

	if (input.error) {
		return {
			...input,
			diagnostics,
		};
	}

	const plain = withPlainGlyphs(input.text);
	const parsed = parseCandidateDiagram(plain, base);
	if (parsed.success) {
		if (plain !== input.text) {
			diagnostics.push(
				"glyph_replaced: arrows and comparison signs are written in ASCII, which every export font draws.",
			);
		}
		diagnostics.push(...(parsed.diagnostics ?? []));
		return {
			...input,
			diagnostics,
			...(parsed.warnings?.length ? { warnings: parsed.warnings } : {}),
			...(parsed.styles?.length ? { styles: parsed.styles } : {}),
			diagram: parsed.diagram,
			...(parsed.flowchart ? { flowchart: parsed.flowchart } : {}),
			...(parsed.edits ? { edits: parsed.edits } : {}),
		};
	}

	diagnostics.push(...parsed.diagnostics);
	return {
		...input,
		diagnostics,
		error: parsed.error,
	};
}

function offeredSlug(icon: string, logos: readonly OfferedLogo[]): string {
	const wanted = icon.trim().toLowerCase();
	return (
		logos.find((logo) =>
			[logo.slug, logo.name, ...(logo.aliases ?? [])].some((name) => name.toLowerCase() === wanted),
		)?.slug ?? wanted
	);
}

function groundFlowchartLogos(
	document: FlowchartDocument,
	logos: readonly OfferedLogo[],
): { readonly diagnostics: string[]; readonly document: FlowchartDocument } {
	const entries = Object.entries(document.nodes);
	const placement = placeNodeLogos(
		entries.flatMap(([id, node]) => {
			const details = flowchartNodeDetails(node);
			if (details.icon === null) return [];
			return [
				{
					id,
					label: details.label,
					...(typeof details.icon === "string"
						? { icon: { slug: offeredSlug(details.icon, logos) } }
						: {}),
				},
			];
		}),
		logos,
	);
	const placed = new Map(placement.nodes.map((node) => [node.id, node.icon?.slug]));
	let changed = false;
	const nodes = Object.fromEntries(
		entries.map(([id, node]) => {
			const details = flowchartNodeDetails(node);
			if (details.icon === null) return [id, node];
			const slug = placed.get(id);
			const icon = slug ?? (document.logos ? null : undefined);
			if (icon === details.icon) return [id, node];
			changed = true;
			const { icon: _icon, ...rest } = details;
			if (icon !== undefined) return [id, { ...rest, icon }];
			return [id, Object.keys(rest).length === 1 ? rest.label : rest];
		}),
	);
	return {
		diagnostics: placement.diagnostics,
		document: changed ? { ...document, nodes } : document,
	};
}

function groundDiagramIcons(
	candidate: DiagramGenerationCandidate & { readonly diagram: CanonicalDiagram },
	request: DiagramGenerationRequest,
): {
	readonly diagnostics: string[];
	readonly diagram: CanonicalDiagram;
	readonly flowchart?: FlowchartDocument;
} {
	const logos = request.prompt.logos ?? [];
	const { diagram } = candidate;
	if (diagram.type === "flowchart" && candidate.flowchart) {
		const grounded = groundFlowchartLogos(candidate.flowchart, logos);
		if (grounded.document === candidate.flowchart)
			return { diagnostics: grounded.diagnostics, diagram, flowchart: candidate.flowchart };
		const drawn = drawnFlowchart(grounded.document);
		return drawn.success
			? { diagnostics: grounded.diagnostics, diagram: drawn.diagram, flowchart: grounded.document }
			: { diagnostics: [], diagram, flowchart: candidate.flowchart };
	}
	if (diagram.type === "sequence") {
		const placement = placeNodeLogos(diagram.participants, logos, "participant");
		return placement.diagnostics.length === 0
			? { diagnostics: [], diagram }
			: {
					diagnostics: placement.diagnostics,
					diagram: { ...diagram, participants: placement.nodes },
				};
	}
	return { diagnostics: [], diagram };
}

export const WRONG_DIAGRAM_TYPE_ERROR = "Generated diagram is not the requested type.";

function withoutDiagram(
	candidate: DiagramGenerationCandidate,
	diagnostics: readonly string[],
	error: string,
): DiagramGenerationCandidate {
	const { diagram: _diagram, flowchart: _flowchart, edits: _edits, ...answer } = candidate;
	return { ...answer, diagnostics: [...candidate.diagnostics, ...diagnostics], error };
}

function keepRequestedWorkflow(
	candidate: DiagramGenerationCandidate & { readonly diagram: CanonicalDiagram },
	request: DiagramGenerationRequest,
	rejected: DiagramGenerationCandidate | undefined,
): DiagramGenerationCandidate {
	const { requestedType, request: wording } = request.prompt;
	const requested =
		(requestedType ?? "flowchart") === "flowchart" ? requestedWorkflow([wording]) : undefined;
	if (!requested) return candidate;
	const { diagram, flowchart } = candidate;
	const trapped = rejected?.diagnostics.some((diagnostic) =>
		diagnostic.startsWith(`flowchart.${NO_EXIT_ISSUE.code}:`),
	);
	const refused = requested.noExit
		? NO_EXIT_ISSUE
		: trapped && diagram.type !== "flowchart"
			? SUBSTITUTE_ISSUE
			: undefined;
	if (refused)
		return withoutDiagram(
			candidate,
			[`flowchart.${refused.code}: ${refused.message} Hint: ${refused.hint}`],
			refused.message,
		);
	if (flowchart?.depicts === undefined) return candidate;
	const drawn = drawnFlowchart(drawnAsRequested(requested, flowchart));
	return drawn.success
		? {
				...candidate,
				diagram: drawn.diagram,
				...(drawn.flowchart ? { flowchart: drawn.flowchart } : {}),
				...(candidate.edits ? { edits: [...candidate.edits, { op: "set", depicts: null }] } : {}),
			}
		: withoutDiagram(candidate, drawn.diagnostics, drawn.error);
}

export function enforceCandidateRequestRequirements(
	answered: DiagramGenerationCandidate,
	request: DiagramGenerationRequest,
	rejected?: DiagramGenerationCandidate,
): DiagramGenerationCandidate {
	if (!answered.diagram || answered.error) return answered;
	const input = keepRequestedWorkflow(
		{ ...answered, diagram: answered.diagram },
		request,
		rejected,
	);
	if (!input.diagram) return input;
	const { requestedType } = request.prompt;
	if (requestedType && input.diagram.type !== requestedType) {
		return withoutDiagram(
			input,
			[
				`explicit_type_not_met: the caller required ${requestedType}, but the response returned ${input.diagram.type}.`,
			],
			WRONG_DIAGRAM_TYPE_ERROR,
		);
	}
	const grounding = groundDiagramIcons({ ...input, diagram: input.diagram }, request);
	return grounding.diagnostics.length > 0 || grounding.diagram !== input.diagram
		? {
				...input,
				diagram: grounding.diagram,
				...(grounding.flowchart ? { flowchart: grounding.flowchart } : {}),
				diagnostics: [...input.diagnostics, ...grounding.diagnostics],
			}
		: input;
}
