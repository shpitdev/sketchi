import { inputIssues, formatContractSchemaError } from "../../build/request-issues";
import { Array, Effect, Predicate, Record, Result, Schema } from "effect";
import { type CanvasSpec } from "@sketchi/drawing";
import { familyBuildContracts } from "../../build/family-build-contracts";
import { familyBuildPipeline } from "../../build/family-build-pipeline";
import { alwaysRenders, keepQuality } from "../../build/family-build-steps";
import { BuildIssue } from "../../build/build-issue";
import { qualityIssues } from "../../build/quality-report";
import {
	BuildIconSource,
	resolveFlowchartLogos,
	fillGroupLogos,
	embedSceneIcons,
} from "../../icons/node-logos";
import { quotedTextIssues } from "../request-coverage";
import { longNodeDescriptions } from "../../graph/scene-elements";
import { NODE_DESCRIPTION_MAX_LINES } from "../../graph/measure";
import { flowchartCoverage } from "./coverage/flowchart-coverage";
import { drawnAsRequested, NO_EXIT_ISSUE, requestedWorkflow } from "./coverage/requested-workflow";
import {
	FlowchartDocumentSchema,
	decodeFlowchartDocument,
	type FlowchartDocument,
} from "./document/document-schemas";
import {
	NormalizedFlowchartSpecSchema,
	normalizeFlowchartSpec,
	type NormalizedFlowchartSpec,
} from "./document/normalize-spec";
import { flowchartDiagramFromDocument } from "./document/diagram-from-document";
import { readRequestedShapes } from "./document/requested-shape-names";
import { FlowchartValidationError } from "./document/diagram-validation";
import {
	FlowchartValidationIssueCodeSchema,
	FLOWCHART_MAX_ISSUES,
	type FlowchartDiagram,
} from "./document/diagram-schemas";
import { assessFlowchartQuality } from "./quality";
import { renderFlowchartDiagram } from "./render";

export const FLOWCHART_REQUEST_MAX_LENGTH = 20_000;
export const FlowchartRequestText = Schema.NonEmptyString.check(
	Schema.isMaxLength(FLOWCHART_REQUEST_MAX_LENGTH, {
		message: `request must be at most ${FLOWCHART_REQUEST_MAX_LENGTH} characters.`,
	}),
);

const flowchartContracts = familyBuildContracts({
	name: "flowchart",
	document: FlowchartDocumentSchema,
	normalized: NormalizedFlowchartSpecSchema,
	tool: FlowchartDocumentSchema,
	requestText: FlowchartRequestText,
	error: Schema.Union([FlowchartValidationError, Schema.declare(Schema.isSchemaError)]),
	issueCodes: FlowchartValidationIssueCodeSchema,
	// Coverage diagnostics were already an open code string in the released Flowchart result.
	publishedIssues: BuildIssue,
	invalidStatus: "invalid_flowchart",
});

function moveRequestOutOfSpec(input: unknown) {
	// Agents sometimes put the user's request inside the document.
	if (typeof input !== "object" || input === null || !("spec" in input) || "request" in input)
		return Result.succeed(input);
	const spec = input.spec;
	if (
		typeof spec !== "object" ||
		spec === null ||
		!("request" in spec) ||
		typeof spec.request !== "string"
	)
		return Result.succeed(input);
	const { request, ...document } = spec;
	return Result.succeed({ ...input, spec: document, request });
}

function keepRequestedWorkflow(input: unknown): Result.Result<unknown, FlowchartValidationError> {
	if (!Predicate.isObject(input) || typeof input["request"] !== "string")
		return Result.succeed(input);
	const requested = requestedWorkflow([input["request"]]);
	const spec = input["spec"];
	if (!requested || !Predicate.isObject(spec)) return Result.succeed(input);
	return requested.noExit
		? Result.fail(FlowchartValidationError.fromIssues([NO_EXIT_ISSUE]))
		: Result.succeed({ ...input, spec: drawnAsRequested(requested, spec) });
}

const resolveFlowchartIcons = Effect.fn("flowchart.resolveIcons")(function* (
	document: FlowchartDocument,
) {
	const normalized = normalizeFlowchartSpec(document);
	if (!normalized.ok) return yield* FlowchartValidationError.fromIssues(normalized.issues);
	const authoredSpec = normalized.spec;
	const source = yield* BuildIconSource;
	const catalog = yield* source.catalog(authoredSpec);
	// Cleaning can empty a string that passed the request boundary.
	yield* Effect.fromResult(decodeFlowchartDocument(authoredSpec));
	const logos = resolveFlowchartLogos(authoredSpec, catalog);
	const normalizedSpec: NormalizedFlowchartSpec = {
		...authoredSpec,
		nodes: Record.map(authoredSpec.nodes, (node, id) => {
			const slug = logos.icons.get(id);
			if (typeof node === "string") return slug ? { label: node, icon: slug } : node;
			if (slug) return { ...node, icon: slug };
			if (typeof node.icon !== "string") return node;
			const { icon: _icon, ...rest } = node;
			return Record.keys<string, unknown>(rest).length === 1 ? rest.label : rest;
		}),
	};
	const built = flowchartDiagramFromDocument(normalizedSpec, { nodeIcons: logos.icons });
	const groupLogos =
		built.ok && normalizedSpec.logos
			? fillGroupLogos(
					built.diagram.groups &&
						Array.map(built.diagram.groups, (group) => ({
							id: group.id,
							label: group.label,
							...(group.parent ? { parent: group.parent } : {}),
						})),
					Array.map(built.diagram.nodes, (node) => ({
						...(node.group ? { group: node.group } : {}),
						...(node.icon ? { icon: node.icon } : {}),
					})),
					catalog,
				)
			: { issues: [], logos: new Map<string, string>() };
	// Resolving group marks changes only their icon; reuse the validated roles and containment.
	const checked = built.ok
		? Result.succeed(
				groupLogos.logos.size === 0
					? built.diagram
					: {
							...built.diagram,
							groups:
								built.diagram.groups &&
								Array.map(built.diagram.groups, (group) => {
									const slug = groupLogos.logos.get(group.id);
									return slug ? { ...group, icon: { slug } } : group;
								}),
						},
			)
		: Result.fail(FlowchartValidationError.fromIssues(built.issues));
	return {
		normalizedSpec,
		checked,
		issues: [
			...Array.map(normalized.notes, (message): BuildIssue => ({
				code: "reference_resolved",
				hint: "Use the resolved declared id in future references.",
				severity: "info",
				stage: "flowchart",
				message,
			})),
			...logos.issues,
			...groupLogos.issues,
		],
		embedIcons: (scene: CanvasSpec) =>
			embedSceneIcons(scene, catalog, { exactIcons: normalizedSpec.logos === "exact" }),
		storedSpec: Effect.succeed(authoredSpec),
	};
});

function flowchartInputIssues(error: Schema.SchemaError): BuildIssue[] {
	return inputIssues(formatContractSchemaError(error));
}

function flowchartDocumentStatus(error: FlowchartValidationError | Schema.SchemaError) {
	return !Schema.isSchemaError(error) &&
		Array.some(error.issues, (entry) => entry.code === "flowchart_too_large")
		? "limit_exceeded"
		: "invalid_flowchart";
}

function flowchartIssues(error: FlowchartValidationError | Schema.SchemaError): BuildIssue[] {
	return Schema.isSchemaError(error)
		? Array.map(
				inputIssues(
					formatContractSchemaError(error),
					() =>
						"Give every title, label, id and note visible text, not only spaces or tool-call debris.",
				).slice(0, FLOWCHART_MAX_ISSUES),
				(entry) => ({
					...entry,
					stage: "flowchart",
					ref: {
						kind: "diagram",
						path: entry.ref?.path && entry.ref.path !== "input" ? `spec.${entry.ref.path}` : "spec",
					},
				}),
			)
		: Array.map(error.issues, (entry) => ({
				code: entry.code,
				severity: "error",
				stage: "flowchart",
				...(entry.ref
					? {
							ref: {
								kind: entry.ref.kind,
								...(entry.ref.id ? { id: entry.ref.id } : {}),
								...(entry.ref.path ? { path: `spec.${entry.ref.path}` } : {}),
							},
						}
					: {}),
				message: entry.message,
				hint: entry.hint,
			}));
}

function flowchartWarnings(
	diagram: FlowchartDiagram,
	request: string | undefined,
	scene: CanvasSpec,
): BuildIssue[] {
	return [
		...Array.map(longNodeDescriptions(scene), (id): BuildIssue => ({
			code: "label_too_long",
			severity: "warning",
			stage: "render",
			ref: { kind: "node", id, path: "spec.nodes.description" },
			message: `Node "${id}" has a description longer than ${NODE_DESCRIPTION_MAX_LINES} lines; it draws in full under the label.`,
			hint: "Keep a description to a short subtitle, and name technologies in the label.",
		})),
		...(request === undefined
			? []
			: Array.map(
					[...quotedTextIssues(request, diagram), ...flowchartCoverage.check(request, diagram)],
					(entry): BuildIssue => ({
						code: entry.code,
						severity: "warning",
						stage: "coverage",
						ref: { kind: "diagram" },
						message: entry.message,
						hint: "Fix it with editFlowchart({ artifactId, edits }) before you answer.",
					}),
				)),
	];
}

export const flowchartBuild = familyBuildPipeline(flowchartContracts, {
	prepare: (input) =>
		Result.flatMap(
			Result.map(moveRequestOutOfSpec(input), readRequestedShapes),
			keepRequestedWorkflow,
		),
	toDiagram: resolveFlowchartIcons,
	assess: assessFlowchartQuality,
	render: alwaysRenders(renderFlowchartDiagram),
	assessScene: keepQuality,
	warnings: flowchartWarnings,
	inputIssues: flowchartInputIssues,
	documentStatus: flowchartDocumentStatus,
	documentIssues: flowchartIssues,
	qualityIssues,
	renderHint: "Simplify the graph or retry with a smaller flowchart.",
});
export type BuildFlowchartResult = typeof flowchartContracts.result.Type;
export type BuildFlowchartToolInput = typeof flowchartContracts.toolInput.Type;
