import { CanvasSpec } from "@sketchi/drawing";
import { convertSceneToExcalidraw } from "@sketchi/drawing/excalidraw";
import {
	families,
	familyForType,
	type DiagramFamily,
	type FamilyBuildResult,
} from "@sketchi/diagrams/family-registry";

import { type NamedPart, writtenField } from "@sketchi/diagrams/build/written-parts";
import { Predicate, Result, Schema } from "effect";
import {
	FlowchartDocumentSchema,
	type FlowchartDocument,
} from "@sketchi/diagrams/families/flowchart/document/document-schemas";
import { conversationTurns, turnsLeadingTo, type ContinuedTurns } from "./conversation-turns";
import { flowchartChanges, partChanges, type DiagramChange } from "./diagram-changes";
import { EDIT_FLOWCHART_TOOL } from "./studio-model-result";
import { type ChatMessage } from "@/features/chat/chat-message";
import { artifactFileUrls } from "@/features/artifacts/artifact-view-client";
import { type ReadyStudioArtifact } from "./drawing-actions";

type MessagePart = ChatMessage["parts"][number];

type StudioBuildResult = FamilyBuildResult;

const EDIT_FLOWCHART_PART = `tool-${EDIT_FLOWCHART_TOOL}` as const;

type DiagramToolPartType = DiagramFamily["toolPart"] | typeof EDIT_FLOWCHART_PART;

export interface DiagramToolPart {
	type: DiagramToolPartType;
	toolCallId: string;
	state: "input-streaming" | "input-available" | "output-available" | "output-error";
	input?: unknown;
	output?: unknown;
	errorText?: string;
}

interface BuildTool {
	readonly noun: string;
	readonly namedParts: (input: unknown) => readonly NamedPart[];
	readonly decodeResult: (output: unknown) => Result.Result<StudioBuildResult, unknown>;
}

const BUILD_TOOLS = new Map<string, BuildTool>(
	families.map((family) => [
		family.toolPart,
		{
			noun: family.docs.noun,
			namedParts: family.namedParts,
			decodeResult: Schema.decodeUnknownResult(family.contracts.output),
		},
	]),
);
const flowchart = familyForType("flowchart");
BUILD_TOOLS.set(EDIT_FLOWCHART_PART, {
	noun: flowchart.docs.noun,
	namedParts: editedNodes,
	decodeResult: Schema.decodeUnknownResult(flowchart.contracts.output),
});

/** The nodes a streaming edit adds or renames. */
function editedNodes(input: unknown): readonly NamedPart[] {
	const edits = Predicate.isObject(input) ? input["edits"] : undefined;
	return (Array.isArray(edits) ? edits : []).flatMap((edit: unknown) => {
		if (!Predicate.isObject(edit)) return [];
		const nodes = edit["op"] === "insert" ? edit["node"] : edit["nodes"];
		return Object.values(Predicate.isObject(nodes) ? nodes : {}).flatMap((node: unknown) => {
			const label = Predicate.isObject(node) ? node["label"] : node;
			return typeof label === "string" ? [{ name: label, part: node }] : [];
		});
	});
}

function buildTool(part: DiagramToolPart) {
	const tool = BUILD_TOOLS.get(part.type);
	if (!tool) throw new Error(`Unknown diagram tool: ${part.type}`);
	return tool;
}

export function isDiagramToolPart(part: MessagePart): part is DiagramToolPart & MessagePart {
	return BUILD_TOOLS.has(part.type);
}

// Parsed tool outputs keep their identity across chat updates (see `chatMessageViews`),
// so each build result and its scene are decoded once.
const decodedResults = new WeakMap<object, StudioBuildResult | undefined>();
const decodedScenes = new WeakMap<StudioBuildResult, CanvasSpec | null>();
const drawings = new WeakMap<CanvasSpec, ReturnType<typeof convertSceneToExcalidraw>>();

export function sceneDrawing(scene: CanvasSpec) {
	const cached = drawings.get(scene);
	if (cached) return cached;
	const drawing = convertSceneToExcalidraw(scene);
	drawings.set(scene, drawing);
	return drawing;
}

/** Charts write their title on the drawing itself. */
export const drawsOwnTitle = ({ elements, title }: CanvasSpec) =>
	elements.some((element) => element.type === "text" && element.text === title);

function buildResultOf(part: DiagramToolPart): StudioBuildResult | undefined {
	if (part.state !== "output-available") return undefined;
	const output = part.output;
	const cacheable = typeof output === "object" && output !== null;
	if (cacheable && decodedResults.has(output)) return decodedResults.get(output);
	const decoded = buildTool(part).decodeResult(output);
	const result = Result.isSuccess(decoded) ? decoded.success : undefined;
	if (cacheable) decodedResults.set(output, result);
	return result;
}

function artifactFromResponse(result: StudioBuildResult): ReadyStudioArtifact | null {
	if (!result.ok) {
		return null;
	}
	const artifactId = result.artifact.artifactId;
	const formats = new Set(result.artifact.formats.map((format) => format.format));
	if (!formats.has("scene") || !formats.has("excalidraw")) {
		return null;
	}
	return { artifactId, urls: artifactFileUrls(artifactId) };
}

function sceneFromResult(result: StudioBuildResult | undefined): CanvasSpec | null {
	if (!result?.ok) {
		return null;
	}
	const cached = decodedScenes.get(result);
	if (cached !== undefined) return cached;
	const scene = result.artifact.formats.find((format) => format.format === "scene")?.inline;
	const decoded = Schema.decodeUnknownResult(CanvasSpec, {
		errors: "all",
		reportInput: true,
	})(scene);
	const spec = Result.isSuccess(decoded) ? decoded.success : null;
	decodedScenes.set(result, spec);
	return spec;
}

export interface DrawingVersion {
	/** The tool call that drew it. */
	readonly id: string;
	readonly number: number;
	/** The user message it answers. */
	readonly turn: string;
	readonly title: string;
	readonly scene: CanvasSpec;
	readonly artifact: ReadyStudioArtifact;
	/** What differs from the version it was made from. The first version has none to differ from. */
	readonly changes: readonly DiagramChange[] | undefined;
}

export interface StudioBuildState {
	readonly activePart: DiagramToolPart | undefined;
	readonly activeNoun: string | undefined;
	/** Names of the parts the model has written so far in a call that is still open. */
	readonly incomingParts: readonly string[];
	/** Calls that ended their turn without a drawing. */
	readonly failures: ReadonlyMap<string, FailedDrawing>;
	readonly versions: ReadonlyMap<string, DrawingVersion>;
	/** The version the next request changes. */
	readonly current: DrawingVersion | undefined;
	readonly shown: DrawingVersion | undefined;
}

export type FailedDrawing = Exclude<StudioBuildResult, { readonly ok: true }>["status"] | "stopped";

const decodeFlowchart = Schema.decodeUnknownResult(FlowchartDocumentSchema);
const flowcharts = new WeakMap<StudioBuildResult, FlowchartDocument | undefined>();

function drawnFlowchart(part: DiagramToolPart): FlowchartDocument | undefined {
	if (part.type !== flowchart.toolPart && part.type !== EDIT_FLOWCHART_PART) return undefined;
	const result = buildResultOf(part);
	if (!result?.ok) return undefined;
	if (flowcharts.has(result)) return flowcharts.get(result);
	const decoded = decodeFlowchart(result.normalizedSpec);
	const document = Result.isSuccess(decoded) ? decoded.success : undefined;
	flowcharts.set(result, document);
	return document;
}

function changesBetween(before: DiagramToolPart, after: DiagramToolPart): readonly DiagramChange[] {
	const [old, now] = [drawnFlowchart(before), drawnFlowchart(after)];
	if (old && now) return flowchartChanges(old, now);
	if (before.type !== after.type) return [];
	const { namedParts } = buildTool(after);
	return partChanges(namedParts(before.input), namedParts(after.input));
}

function incomingParts(part: DiagramToolPart): readonly string[] {
	const parts = buildTool(part).namedParts(part.input);
	const last = parts.at(-1);
	// Many parts are written id first, so the last one may still be about to get its name.
	const hasOnlyId = last !== undefined && last.name === writtenField(last.part, "id");
	return (part.state === "input-streaming" && hasOnlyId ? parts.slice(0, -1) : parts)
		.map(({ name }) => name.trim())
		.filter((name) => name.length > 0)
		.slice(0, 24);
}

export function deriveBuildState(options: {
	readonly messages: readonly ChatMessage[];
	readonly busy: boolean;
	readonly continued: ContinuedTurns;
	readonly chosen: string | undefined;
}): StudioBuildState {
	const turns = conversationTurns(options.messages);
	const drawn = new Map<
		string,
		{ readonly part: DiagramToolPart; readonly version: DrawingVersion }
	>();
	const versions = new Map<string, DrawingVersion>();
	const failures = new Map<string, FailedDrawing>();
	const versionBehind = (turn: string) =>
		turnsLeadingTo(turns, options.continued, turn)
			.map(({ id }) => drawn.get(id))
			.findLast((entry) => entry !== undefined);
	let activePart: DiagramToolPart | undefined;
	for (const [index, turn] of turns.entries()) {
		const parts = turn.messages.flatMap((message) => message.parts.filter(isDiagramToolPart));
		const running = options.busy && index === turns.length - 1;
		if (running) activePart = parts.find((part) => part.state.startsWith("input-"));
		// A turn may redraw what it just drew, so its last accepted call is the version it leaves.
		const accepted = parts.findLast((part) => buildResultOf(part)?.ok);
		const result = accepted && buildResultOf(accepted);
		const scene = sceneFromResult(result);
		const artifact = result ? artifactFromResponse(result) : null;
		if (accepted && scene && artifact) {
			const before = versionBehind(turn.id);
			const version: DrawingVersion = {
				id: accepted.toolCallId,
				number: versions.size + 1,
				turn: turn.id,
				title: scene.title,
				scene,
				artifact,
				changes: before && changesBetween(before.part, accepted),
			};
			drawn.set(turn.id, { part: accepted, version });
			versions.set(version.id, version);
			continue;
		}
		const last = parts.at(-1);
		if (!last || running) continue;
		const failed = buildResultOf(last);
		failures.set(
			last.toolCallId,
			failed && !failed.ok
				? failed.status
				: last.state.startsWith("input-")
					? "stopped"
					: "render_failed",
		);
	}
	const latestTurn = turns.at(-1)?.id;
	const current = latestTurn === undefined ? undefined : versionBehind(latestTurn)?.version;
	return {
		activePart,
		activeNoun: activePart && buildTool(activePart).noun,
		incomingParts: activePart ? incomingParts(activePart) : [],
		failures,
		versions,
		current,
		shown: (options.chosen === undefined ? undefined : versions.get(options.chosen)) ?? current,
	};
}
