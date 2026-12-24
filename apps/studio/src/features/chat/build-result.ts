import { CanvasSpec } from "@sketchi/drawing";
import { convertSceneToExcalidraw } from "@sketchi/drawing/excalidraw";
import {
	families,
	familyForType,
	type DiagramFamily,
	type FamilyBuildResult,
} from "@sketchi/diagrams/family-registry";

import { Predicate, Result, Schema } from "effect";
import { EDIT_FLOWCHART_TOOL } from "./studio-model-result";
import { type ChatMessage } from "@/features/chat/chat-message";
import { artifactFileUrls } from "@/features/artifacts/artifact-view-client";
import { type ReadyStudioArtifact } from "./surface";

type MessagePart = ChatMessage["parts"][number];

export type StudioBuildResult = FamilyBuildResult;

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
	readonly toolLabels: (input: unknown) => readonly string[];
	readonly decodeResult: (output: unknown) => Result.Result<StudioBuildResult, unknown>;
}

const BUILD_TOOLS = new Map<string, BuildTool>(
	families.map((family) => [
		family.toolPart,
		{
			noun: family.docs.noun,
			toolLabels: family.toolLabels,
			decodeResult: Schema.decodeUnknownResult(family.contracts.output),
		},
	]),
);
const flowchart = familyForType("flowchart");
BUILD_TOOLS.set(EDIT_FLOWCHART_PART, {
	noun: flowchart.docs.noun,
	toolLabels: editedNodeLabels,
	decodeResult: Schema.decodeUnknownResult(flowchart.contracts.output),
});

/** The labels a streaming edit gives to nodes it adds or renames. */
function editedNodeLabels(input: unknown): readonly string[] {
	const edits = Predicate.isObject(input) ? input["edits"] : undefined;
	return (Array.isArray(edits) ? edits : []).flatMap((edit: unknown) => {
		if (!Predicate.isObject(edit)) return [];
		const nodes = edit["op"] === "insert" ? edit["node"] : edit["nodes"];
		return Object.values(Predicate.isObject(nodes) ? nodes : {}).flatMap((node: unknown) => {
			const label = Predicate.isObject(node) ? node["label"] : node;
			return typeof label === "string" ? [label] : [];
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

export function diagramToolCardStatus(
	part: DiagramToolPart,
	active: boolean,
): { readonly stopped: boolean; readonly title: string; readonly writing: boolean } {
	const family = buildTool(part).noun;
	if (part.state === "input-streaming" || part.state === "input-available") {
		if (!active) return { stopped: true, title: `Stopped drawing your ${family}`, writing: false };
		return {
			stopped: false,
			title:
				part.state === "input-streaming" ? `Drawing your ${family}` : `Checking your ${family}`,
			writing: true,
		};
	}
	if (part.state === "output-error") {
		return { stopped: false, title: "Couldn’t finish the diagram", writing: false };
	}
	return {
		stopped: false,
		title: buildResultOf(part)?.ok ? "Diagram ready" : "Diagram needs changes",
		writing: false,
	};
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

export function buildResultOf(part: DiagramToolPart): StudioBuildResult | undefined {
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

export interface StudioBuildState {
	activePart: DiagramToolPart | undefined;
	acceptedResult: StudioBuildResult | undefined;
	displayResult: StudioBuildResult | undefined;
	buildMode: boolean;
	scene: CanvasSpec | null;
	artifact: ReadyStudioArtifact | null;
	ghostLabels: string[];
}

export function deriveBuildState(
	messages: readonly ChatMessage[],
	busy: boolean,
): StudioBuildState {
	const toolParts = messages.flatMap((message) => message.parts.filter(isDiagramToolPart));
	const results = toolParts.map(buildResultOf).filter((result) => result !== undefined);
	const displayResult = results.at(-1);
	const acceptedResult = [...results].reverse().find((result) => result.ok);
	const latestAssistant = messages.findLast((message) => message.role === "assistant");
	const activePart = busy
		? latestAssistant?.parts
				.filter(isDiagramToolPart)
				.find((part) => part.state === "input-streaming" || part.state === "input-available")
		: undefined;
	const ghostLabels = activePart
		? buildTool(activePart)
				.toolLabels(activePart.input)
				.map((label) => label.trim())
				.filter((label) => label.length > 0)
				.slice(0, 24)
		: [];
	return {
		buildMode: toolParts.length > 0,
		displayResult,
		acceptedResult,
		activePart,
		scene: sceneFromResult(acceptedResult),
		artifact: acceptedResult ? artifactFromResponse(acceptedResult) : null,
		ghostLabels,
	};
}
