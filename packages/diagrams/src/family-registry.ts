import { flowchartBuild } from "./families/flowchart/build";
import { sequenceFixture } from "./families/sequence/fixtures";
import { sequenceBuild } from "./families/sequence/build";
import { vennBuild } from "./families/venn/build";
import { Effect, Predicate, Result, Schema } from "effect";
import { docs as chartFamilyDocs } from "./families/chart/docs";
import * as chartFamily from "./families/chart/document";
import { chartBuild } from "./families/chart/build";
import { docs as classFamilyDocs } from "./families/class/docs";
import * as classFamily from "./families/class/document";
import { classBuild } from "./families/class/build";
import { docs as erFamilyDocs } from "./families/er/docs";
import * as erFamily from "./families/er/document";
import { erBuild } from "./families/er/build";
import * as flowchartFamily from "./families/flowchart/diagram";
import { docs as flowchartFamilyDocs } from "./families/flowchart/docs";
import { docs as ganttFamilyDocs } from "./families/gantt/docs";
import * as ganttFamily from "./families/gantt/document";
import { ganttBuild } from "./families/gantt/build";
import { docs as journeyFamilyDocs } from "./families/journey/docs";
import * as journeyFamily from "./families/journey/document";
import { journeyBuild } from "./families/journey/build";
import { mindmapBuild } from "./families/mindmap/build";
import { docs as mindmapFamilyDocs } from "./families/mindmap/docs";
import { mindmapFixture } from "./families/mindmap/fixtures";

import { docs as orgChartFamilyDocs } from "./families/org-chart/docs";
import * as orgChartFamily from "./families/org-chart/document";
import { orgChartBuild } from "./families/org-chart/build";
import { docs as quadrantFamilyDocs } from "./families/quadrant/docs";
import * as quadrantFamily from "./families/quadrant/document";
import { quadrantBuild } from "./families/quadrant/build";
import { docs as sankeyFamilyDocs } from "./families/sankey/docs";
import * as sankeyFamily from "./families/sankey/document";
import { sankeyBuild } from "./families/sankey/build";
import { docs as sequenceFamilyDocs } from "./families/sequence/docs";

import { docs as stateMachineFamilyDocs } from "./families/state-machine/docs";
import * as stateMachineFamily from "./families/state-machine/document";
import { stateMachineBuild } from "./families/state-machine/build";
import { renderStateMachineDiagram } from "./families/state-machine/render";
import { docs as timelineFamilyDocs } from "./families/timeline/docs";
import * as timelineFamily from "./families/timeline/document";
import { timelineBuild } from "./families/timeline/build";
import { docs as vennFamilyDocs } from "./families/venn/docs";
import * as vennFamily from "./families/venn/document";

import { docs as wireframeFamilyDocs } from "./families/wireframe/docs";
import * as wireframeFamily from "./families/wireframe/document";
import { wireframeBuild } from "./families/wireframe/build";
import { renderFlowchartDiagram } from "./families/flowchart/render";
import { flowchartFixture } from "./families/flowchart/fixtures/index";
import { isStructurallyValidChartMark } from "./families/chart/render";
import { isStructurallyValidClassBox } from "./families/class/render";
import { isStructurallyValidErOptional, isStructurallyValidErTable } from "./families/er/render";
import { isStructurallyValidGanttMark } from "./families/gantt/render";
import { isStructurallyValidJourneyMark } from "./families/journey/render";
import { isStructurallyValidQuadrantMark } from "./families/quadrant/render";
import { isStructurallyValidSankeyMark } from "./families/sankey/render";
import {
	isStructurallyValidSequenceActivation,
	isStructurallyValidSequenceLifeline,
} from "./families/sequence/render";
import { isStructurallyValidTimelineMarker } from "./families/timeline/render";
import { isStructurallyValidVennSet } from "./families/venn/render";
import { isStructurallyValidStateMarker } from "./graph/scene-elements";
import type { CanvasInput } from "./canvas/canvas-input";
import { classCoverage } from "./families/class/coverage";
import { erCoverage } from "./families/er/coverage";
import { flowchartCoverage } from "./families/flowchart/coverage";
import { sequenceCoverage } from "./families/sequence/coverage";
import type { CoverageIssue } from "./families/request-coverage";

type CanvasNodeInput = Extract<CanvasInput["elements"][number], { readonly type: "node" }>;
/**
 * The renderer roles a family's drawing gives canvas nodes. A hand-edited node keeps its role only
 * while the family's check still finds the structure that role draws.
 */
type CanvasRoles = Readonly<Record<string, (scene: CanvasInput, node: CanvasNodeInput) => boolean>>;
const NO_CANVAS_ROLES: CanvasRoles = {};

function canonical<S extends Schema.Top & { readonly Type: { readonly type: string } }, E, RE>(
	schema: S,
	type: S["Type"]["type"],
	validate: (diagram: S["Type"]) => Result.Result<S["Type"], E>,
	render: (diagram: S["Type"]) => Result.Result<import("@sketchi/drawing").CanvasSpec, RE>,
	counts: (diagram: S["Type"]) => import("./build/quality-report").DiagramCounts,
): {
	readonly schema: S;
	readonly counts: (diagram: {
		readonly type: string;
	}) => import("./build/quality-report").DiagramCounts;
	readonly validate: (diagram: { readonly type: string }) => Result.Result<S["Type"], E>;
	readonly render: (diagram: {
		readonly type: string;
	}) => Result.Result<import("@sketchi/drawing").CanvasSpec, RE>;
} {
	// Only the tag is needed here: callers already carry the canonical schema's union.
	const matches = (diagram: { readonly type: string }): diagram is S["Type"] =>
		diagram.type === type;
	return {
		schema,
		counts: (diagram) => {
			if (!matches(diagram)) throw new Error("Mismatched canonical family");
			return counts(diagram);
		},
		validate: (diagram: { readonly type: string }): Result.Result<S["Type"], E> => {
			if (!matches(diagram)) throw new Error("Mismatched canonical family");
			return validate(diagram);
		},
		render: (diagram: {
			readonly type: string;
		}): Result.Result<import("@sketchi/drawing").CanvasSpec, RE> => {
			if (!matches(diagram)) throw new Error("Mismatched canonical family");
			return render(diagram);
		},
	};
}

/**
 * What a family checks of a generated diagram against what its request states outright, and
 * whether a repair keeps what the original drew of the request.
 */
interface FamilyCoverage {
	readonly check: (request: string, diagram: { readonly type: string }) => readonly CoverageIssue[];
	readonly keeps: (
		request: string,
		original: { readonly type: string },
		repaired: { readonly type: string },
	) => boolean;
}

function coverage<N extends { readonly type: string }>(
	type: N["type"],
	owner: {
		readonly check: (request: string, diagram: N) => readonly CoverageIssue[];
		readonly keeps: (request: string, original: N, repaired: N) => boolean;
	},
): FamilyCoverage {
	const matches = (diagram: { readonly type: string }): diagram is N => diagram.type === type;
	return {
		check: (request, diagram) => {
			if (!matches(diagram)) throw new Error("Mismatched canonical family");
			return owner.check(request, diagram);
		},
		// A repair drawn as another family keeps nothing of the original.
		keeps: (request, original, repaired) =>
			matches(original) && matches(repaired) && owner.keeps(request, original, repaired),
	};
}

/** A family's canonical diagram as the `{ type, spec }` document a build reads and stores. */
function documentFrom<N extends { readonly type: string }, Spec>(
	type: string,
	spec: (diagram: N) => Spec,
) {
	const matches = (diagram: { readonly type: string }): diagram is N => diagram.type === type;
	return (diagram: {
		readonly type: string;
	}): { readonly type: N["type"]; readonly spec: Spec } => {
		if (!matches(diagram)) throw new Error("Mismatched canonical family");
		return { type: diagram.type, spec: spec(diagram) };
	};
}

const withoutTag = <N extends { readonly type: string }>({
	type: _type,
	...spec
}: N): Omit<N, "type"> => spec;

/**
 * Canonical documents already owned by a build need only the dispatch tag removed for storage,
 * unless the family supplies its own spec.
 */
function fromBuild<
	D,
	N extends { readonly type: string },
	E,
	const S extends string,
	T extends Schema.Top,
	R,
>(
	build: ReturnType<typeof import("./build/define-family-build").defineBuild<D, N, E, S, T, R>>,
	toSpec?: (diagram: N) => D,
) {
	return {
		canonical: canonical(
			build.normalized,
			build.name,
			(diagram) => Result.map(build.check(diagram), () => diagram),
			(diagram) => {
				const rendered = build.render(diagram);
				return Result.isResult(rendered) ? rendered : Result.succeed(rendered);
			},
			build.counts,
		),
		validationError: build.error,
		toDocument: toSpec ? documentFrom(build.name, toSpec) : documentFrom(build.name, withoutTag<N>),
	};
}

function family<
	const O extends string,
	D,
	N,
	C,
	E,
	const S extends string,
	T extends Schema.Top & { readonly DecodingServices: never },
	P extends Schema.Codec<import("./build/build-issue").BuildIssue>,
	R extends import("./icons/node-logos").BuildIconSource,
	const F extends {
		readonly operation: O;
		readonly path: string;
		readonly fixture: { readonly type: string };
		readonly canonical: {
			readonly schema: Schema.Top;
			readonly counts: (diagram: {
				readonly type: string;
			}) => import("./build/quality-report").DiagramCounts;
		};
		readonly validationError: Schema.Top;
		readonly docs: {
			readonly choice: { readonly label: string };
			readonly noun: string;
			readonly toolName: string;
		};
		readonly canvasRoles?: CanvasRoles;
		readonly coverage?: FamilyCoverage;
	},
>(
	definition: F & {
		readonly build: ReturnType<
			typeof import("./build/define-family-build").defineBuild<D, N, E, S, T, R, C, P>
		>;
		/** The labels a Studio chat tool call names, drawn faintly while the diagram builds. */
		readonly toolLabels: (spec: T["Type"]) => readonly string[];
	},
) {
	const build = definition.build;
	const decodeToolSpec = Schema.decodeUnknownResult(build.tool);
	const type: F["fixture"]["type"] = definition.fixture.type;
	const document = Schema.Struct({ type: Schema.Literal(type), spec: build.document });
	const familyCoverage: FamilyCoverage | undefined = definition.coverage;
	return {
		...definition,
		label: definition.docs.choice.label,
		type,
		spec: build.document,
		request: build.request,
		contracts: {
			input: build.input,
			output: build.result,
			accepted: build.accepted,
			rejected: build.rejected,
		},
		canvasRoles: definition.canvasRoles ?? NO_CANVAS_ROLES,
		coverage: familyCoverage,
		studioInput: build.toolInput,
		toolPart: `tool-${definition.docs.toolName}` as const,
		toolLabels: (input: unknown): readonly string[] => {
			const decoded = decodeToolSpec(Predicate.isObject(input) ? input["spec"] : undefined);
			return Result.isSuccess(decoded) ? definition.toolLabels(decoded.success) : [];
		},
		counts: definition.canonical.counts,
		prepare: build.prepare,
		decode: build.decode,
		document,
		decodeDocument: (input: unknown) =>
			Effect.fromResult(build.prepare({ spec: input })).pipe(
				Effect.flatMap((prepared) =>
					Schema.decodeUnknownEffect(build.document, { errors: "all" })(
						typeof prepared === "object" && prepared !== null && "spec" in prepared
							? prepared.spec
							: undefined,
					),
				),
				Effect.map((spec) => ({ type, spec })),
			),
	};
}

const topicLabels = (topic: {
	readonly label: string;
	readonly children?: readonly { readonly label: string }[] | undefined;
}): string[] => [topic.label, ...(topic.children ?? []).flatMap(topicLabels)];

/** One composition of the existing family owners. Runtime selection is bound by the server host. */
const flowchartDescriptor = family({
	operation: "buildFlowchart",
	path: "/api/v1/flowcharts/build",
	canvasRoles: {
		swimlane: (_scene, node) => node.shape === "rectangle" && !node.icon,
		"swimlane-header": (_scene, node) => node.shape === "rectangle" && !node.icon,
		// A zone's logo sits in its header.
		zone: (_scene, node) => node.shape === "rectangle",
	},
	canonical: canonical(
		flowchartFamily.FlowchartDiagram,
		flowchartFixture.type,
		flowchartFamily.validateFlowchartDiagram,
		(diagram) => Result.succeed(renderFlowchartDiagram(diagram)),
		flowchartFamily.counts,
	),
	validationError: flowchartFamily.FlowchartValidationError,
	coverage: coverage(flowchartFixture.type, flowchartCoverage),
	fixture: flowchartFixture,
	build: flowchartBuild,
	docs: flowchartFamilyDocs,
	toolLabels: (spec) =>
		Object.values(spec.nodes).map((node) => (typeof node === "string" ? node : node.label)),
});

const mindmapDescriptor = family({
	operation: "buildMindmap",
	path: "/api/v1/mindmaps/build",
	build: mindmapBuild,
	// A stored mind map lays out left or right of its root.
	...fromBuild(mindmapBuild, (diagram) => ({
		id: diagram.id,
		title: diagram.title,
		root: diagram.root,
		layout: { direction: diagram.layout.direction === "RL" ? ("RL" as const) : ("LR" as const) },
		style: diagram.style,
	})),
	fixture: mindmapFixture,
	docs: mindmapFamilyDocs,
	toolLabels: (spec) => topicLabels(spec.root),
});

const sequenceDiagramDescriptor = family({
	operation: "buildSequenceDiagram",
	path: "/api/v1/sequences/build",
	canvasRoles: {
		"sequence-lifeline": isStructurallyValidSequenceLifeline,
		"sequence-activation": isStructurallyValidSequenceActivation,
	},
	build: sequenceBuild,
	...fromBuild(sequenceBuild),
	coverage: coverage(sequenceFixture.type, sequenceCoverage),
	fixture: sequenceFixture,
	docs: sequenceFamilyDocs,
	toolLabels: (spec) => spec.participants.map((participant) => participant.label),
});

const timelineDescriptor = family({
	operation: "buildTimeline",
	path: "/api/v1/timelines/build",
	canvasRoles: { "timeline-marker": (_scene, node) => isStructurallyValidTimelineMarker(node) },
	build: timelineBuild,
	...fromBuild(timelineBuild),
	fixture: timelineFamily.timelineFixture,
	docs: timelineFamilyDocs,
	toolLabels: (spec) => spec.events.map((event) => event.label),
});

const chartDescriptor = family({
	operation: "buildChart",
	path: "/api/v1/charts/build",
	canvasRoles: { "chart-mark": (_scene, node) => isStructurallyValidChartMark(node) },
	build: chartBuild,
	...fromBuild(chartBuild),
	fixture: chartFamily.chartFixture,
	docs: chartFamilyDocs,
	toolLabels: (spec) => spec.categories,
});

const stateMachineDescriptor = family({
	operation: "buildStateMachine",
	path: "/api/v1/state-machines/build",
	canvasRoles: { "state-marker": (_scene, node) => isStructurallyValidStateMarker(node) },
	build: stateMachineBuild,
	// Canonical State validation materializes omitted composite entries for CLI/generator callers.
	canonical: canonical(
		stateMachineFamily.StateMachineDiagram,
		stateMachineFamily.stateMachineFixture.type,
		stateMachineFamily.validateStateMachineDiagram,
		(diagram) => Result.succeed(renderStateMachineDiagram(diagram)),
		stateMachineFamily.counts,
	),
	validationError: stateMachineFamily.StateMachineValidationError,
	toDocument: documentFrom("state-machine", withoutTag<stateMachineFamily.StateMachineDiagram>),
	fixture: stateMachineFamily.stateMachineFixture,
	docs: stateMachineFamilyDocs,
	toolLabels: (spec) =>
		spec.states.flatMap((state) => {
			const label = stateMachineFamily.stateLabel(state);
			return label === undefined ? [] : [label];
		}),
});

const ganttDescriptor = family({
	operation: "buildGantt",
	path: "/api/v1/gantts/build",
	canvasRoles: { "gantt-mark": (_scene, node) => isStructurallyValidGanttMark(node) },
	build: ganttBuild,
	...fromBuild(ganttBuild),
	fixture: ganttFamily.ganttFixture,
	docs: ganttFamilyDocs,
	toolLabels: (spec) => spec.tasks.map((task) => task.label),
});

const erDiagramDescriptor = family({
	operation: "buildErDiagram",
	path: "/api/v1/er-diagrams/build",
	canvasRoles: {
		"er-table": (_scene, node) => isStructurallyValidErTable(node),
		"er-optional": (_scene, node) => isStructurallyValidErOptional(node),
	},
	build: erBuild,
	...fromBuild(erBuild),
	coverage: coverage(erFamily.erFixture.type, erCoverage),
	fixture: erFamily.erFixture,
	docs: erFamilyDocs,
	toolLabels: (spec) => spec.entities.map((entity) => entity.name ?? entity.id),
});

const classDiagramDescriptor = family({
	operation: "buildClassDiagram",
	path: "/api/v1/class-diagrams/build",
	canvasRoles: { "class-box": (_scene, node) => isStructurallyValidClassBox(node) },
	build: classBuild,
	...fromBuild(classBuild),
	coverage: coverage(classFamily.classFixture.type, classCoverage),
	fixture: classFamily.classFixture,
	docs: classFamilyDocs,
	toolLabels: (spec) => spec.classes.map((node) => node.name ?? node.id),
});

const orgChartDescriptor = family({
	operation: "buildOrgChart",
	path: "/api/v1/org-charts/build",
	build: orgChartBuild,
	...fromBuild(orgChartBuild),
	fixture: orgChartFamily.orgChartFixture,
	docs: orgChartFamilyDocs,
	toolLabels: (spec) => spec.people.map((person) => person.name),
});

const vennDiagramDescriptor = family({
	operation: "buildVennDiagram",
	path: "/api/v1/venn-diagrams/build",
	canvasRoles: { "venn-set": (_scene, node) => isStructurallyValidVennSet(node) },
	build: vennBuild,
	...fromBuild(vennBuild),
	fixture: vennFamily.vennFixture,
	docs: vennFamilyDocs,
	toolLabels: (spec) => spec.sets.map((set) => set.label),
});

const journeyMapDescriptor = family({
	operation: "buildJourneyMap",
	path: "/api/v1/journey-maps/build",
	canvasRoles: { "journey-mark": (_scene, node) => isStructurallyValidJourneyMark(node) },
	build: journeyBuild,
	...fromBuild(journeyBuild),
	fixture: journeyFamily.journeyFixture,
	docs: journeyFamilyDocs,
	toolLabels: (spec) => spec.stages.flatMap((stage) => stage.steps.map((step) => step.label)),
});

const sankeyDescriptor = family({
	operation: "buildSankey",
	path: "/api/v1/sankey-diagrams/build",
	canvasRoles: { "sankey-mark": (_scene, node) => isStructurallyValidSankeyMark(node) },
	build: sankeyBuild,
	...fromBuild(sankeyBuild),
	fixture: sankeyFamily.sankeyFixture,
	docs: sankeyFamilyDocs,
	toolLabels: (spec) => spec.nodes.map((node) => node.label),
});

const wireframeDescriptor = family({
	operation: "buildWireframe",
	path: "/api/v1/wireframes/build",
	canvasRoles: {
		"wireframe-widget": (_scene, node) => !node.icon,
		"wireframe-region": (_scene, node) => !node.icon,
	},
	build: wireframeBuild,
	...fromBuild(wireframeBuild),
	fixture: wireframeFamily.wireframeFixture,
	docs: wireframeFamilyDocs,
	toolLabels: (spec) => spec.screens.map((screen) => screen.name),
});

const quadrantChartDescriptor = family({
	operation: "buildQuadrantChart",
	path: "/api/v1/quadrant-charts/build",
	canvasRoles: { "quadrant-mark": (_scene, node) => isStructurallyValidQuadrantMark(node) },
	build: quadrantBuild,
	...fromBuild(quadrantBuild),
	fixture: quadrantFamily.quadrantFixture,
	docs: quadrantFamilyDocs,
	toolLabels: (spec) => spec.points.map((point) => point.label),
});

export const families: readonly [
	typeof flowchartDescriptor,
	typeof mindmapDescriptor,
	typeof sequenceDiagramDescriptor,
	typeof timelineDescriptor,
	typeof chartDescriptor,
	typeof stateMachineDescriptor,
	typeof ganttDescriptor,
	typeof erDiagramDescriptor,
	typeof classDiagramDescriptor,
	typeof orgChartDescriptor,
	typeof vennDiagramDescriptor,
	typeof journeyMapDescriptor,
	typeof sankeyDescriptor,
	typeof wireframeDescriptor,
	typeof quadrantChartDescriptor,
] = [
	flowchartDescriptor,
	mindmapDescriptor,
	sequenceDiagramDescriptor,
	timelineDescriptor,
	chartDescriptor,
	stateMachineDescriptor,
	ganttDescriptor,
	erDiagramDescriptor,
	classDiagramDescriptor,
	orgChartDescriptor,
	vennDiagramDescriptor,
	journeyMapDescriptor,
	sankeyDescriptor,
	wireframeDescriptor,
	quadrantChartDescriptor,
];

export type DiagramFamily = (typeof families)[number];
export type DiagramTypeValue = DiagramFamily["type"];
export type FamilyBuildOperation = DiagramFamily["operation"];
export type FamilyBuildResult = DiagramFamily["contracts"]["output"]["Type"];
export const DIAGRAM_TYPES = families.map((family) => family.type);
/** The status a family's build refuses its own invalid document with, such as invalid_venn_diagram. */
export type FamilyInvalidStatus = DiagramFamily["build"]["invalidStatus"];
export function isFamilyInvalidStatus(status: string): status is FamilyInvalidStatus {
	return families.some((family) => family.build.invalidStatus === status);
}
export const FAMILY_BUILD_OPERATIONS = families.map((family) => family.operation);
export const CanonicalDiagramSchema = Schema.Union(
	families.map((family) => family.canonical.schema),
).pipe(Schema.toTaggedUnion("type"));
export type CanonicalDiagram = DiagramFamily["canonical"]["schema"]["Type"];
export type CanonicalValidationError = DiagramFamily["validationError"]["Type"];

export function familyForType<Type extends DiagramTypeValue>(
	type: Type,
): Extract<DiagramFamily, { readonly type: Type }> {
	const family = families.find(
		(family): family is Extract<DiagramFamily, { readonly type: Type }> => family.type === type,
	);
	if (!family) throw new Error(`Unknown diagram family: ${type}`);
	return family;
}
export function validateCanonicalDiagram(
	diagram: CanonicalDiagram,
): Result.Result<CanonicalDiagram, CanonicalValidationError> {
	return familyForType(diagram.type).canonical.validate(diagram);
}
export function parseCanonicalDiagram(
	input: unknown,
): Result.Result<CanonicalDiagram, Schema.SchemaError | CanonicalValidationError> {
	if (typeof input === "object" && input !== null && "type" in input) {
		const owner = families.find((entry) => entry.type === input.type);
		if (owner && "prepare" in owner) {
			const prepared: Result.Result<unknown, CanonicalValidationError | Schema.SchemaError> =
				owner.prepare({
					spec: input,
				});
			if (Result.isFailure(prepared)) return Result.fail(prepared.failure);
		}
	}
	return Result.flatMap(
		Schema.decodeUnknownResult(CanonicalDiagramSchema, { errors: "all" })(input),
		validateCanonicalDiagram,
	);
}
export function renderDiagram(
	diagram: CanonicalDiagram,
): Result.Result<
	import("@sketchi/drawing").CanvasSpec,
	CanonicalValidationError | Schema.SchemaError
> {
	return familyForType(diagram.type).canonical.render(diagram);
}

export type CanonicalDiagramDocument = DiagramFamily["document"]["Type"];
