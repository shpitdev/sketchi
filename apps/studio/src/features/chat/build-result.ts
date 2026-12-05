import { CanvasSpec } from "@sketchi/drawing";
import { convertSceneToExcalidraw } from "@sketchi/drawing/excalidraw";
import { families, type DiagramFamily, type FamilyBuildResult } from "@sketchi/diagrams/family";

import { Result, Schema } from "effect";
import { type ChatMessage } from "@/features/chat/chat-message";
import { artifactFileUrls } from "@/features/artifacts/artifact-view-client";
import { type ReadyStudioArtifact } from "./surface";

type MessagePart = ChatMessage["parts"][number];

/** A canonical build result from any Studio build tool. */
export type StudioBuildResult = FamilyBuildResult;

export type DiagramToolPartType = DiagramFamily["toolPart"];

export interface DiagramToolPart {
	type: DiagramToolPartType;
	toolCallId: string;
	state: "input-streaming" | "input-available" | "output-available" | "output-error";
	input?: unknown;
	output?: unknown;
	errorText?: string;
}

const BUILD_TOOLS = new Map(
	families.map((family) => [
		family.toolPart,
		{ family, decodeResult: Schema.decodeUnknownResult(family.contracts.output) },
	]),
);

function buildTool(part: DiagramToolPart) {
	const tool = BUILD_TOOLS.get(part.type);
	if (!tool) throw new Error(`Unknown diagram tool: ${part.type}`);
	return tool;
}

export function isDiagramToolPart(part: MessagePart): part is DiagramToolPart & MessagePart {
	return families.some((family) => family.toolPart === part.type);
}

/**
 * The tool card heading, and whether the call is still being written or
 * checked. A call still waiting for input when its run is no longer active was
 * stopped, and never finishes drawing.
 */
export function diagramToolCardStatus(
	part: DiagramToolPart,
	active: boolean,
): { readonly stopped: boolean; readonly title: string; readonly writing: boolean } {
	const family = buildTool(part).family.docs.noun;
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

/** The accepted scene as Excalidraw draws it, converted once per scene. */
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
	const decoded: Result.Result<StudioBuildResult, unknown> = buildTool(part).decodeResult(output);
	const result = Result.isSuccess(decoded) ? decoded.success : undefined;
	if (cacheable) decodedResults.set(output, result);
	return result;
}

export function artifactFromResponse(result: StudioBuildResult): ReadyStudioArtifact | null {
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

export function sceneFromResult(result: StudioBuildResult | undefined): CanvasSpec | null {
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
				.family.toolLabels(activePart.input)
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
