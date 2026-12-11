import "@tanstack/react-start/server-only";

import { CanvasSpec } from "@sketchi/drawing";
import { convertSceneToExcalidraw, ExcalidrawElement } from "@sketchi/drawing/excalidraw";
import {
	ArtifactStorage,
	type ArtifactStorageError,
	BuildRuntimeEnvironment,
	editFlowchart,
	flowchartEditsFromExcalidraw,
	type FlowchartEdit,
	StoredFlowchartDocumentSchema,
} from "@sketchi/diagrams/flowchart";
import { Array, Context, Effect, Layer, Option, Predicate, Schema, String } from "effect";

import type { StudioDrawing } from "./contracts";
import { StudioSourceArtifactError, type StudioProjectsError } from "./errors.server";

export interface StudioFlowchartCanvasEditsShape {
	/**
	 * Returns the artifact whose flowchart document matches the saved canvas. That is
	 * `artifactId` itself unless the canvas holds flowchart edits and rendering the
	 * edited document reproduces the canvas.
	 */
	readonly applyCanvasEdits: (input: {
		readonly artifactId: string;
		readonly canvas: StudioDrawing;
		/** The last saved drawing, the canvas the editor opened when one exists. */
		readonly openedDrawing: Effect.Effect<StudioDrawing | undefined, StudioProjectsError>;
	}) => Effect.Effect<string, StudioProjectsError>;
}

export class StudioFlowchartCanvasEdits extends Context.Service<
	StudioFlowchartCanvasEdits,
	StudioFlowchartCanvasEditsShape
>()("@sketchi/studio/projects/StudioFlowchartCanvasEdits") {}

const decodeElements = Schema.decodeUnknownEffect(Schema.Array(ExcalidrawElement));

const GEOMETRY_TOLERANCE = 1;
const STYLE_KEYS = [
	"angle",
	"backgroundColor",
	"endArrowhead",
	"fillStyle",
	"fontFamily",
	"fontSize",
	"frameId",
	"groupIds",
	"link",
	"locked",
	"opacity",
	"roughness",
	"startArrowhead",
	"strokeColor",
	"strokeStyle",
	"strokeWidth",
	"textAlign",
	"verticalAlign",
	"containerId",
];
const ROUTE_KEYS = ["elbowed", "roundness", "x", "y", "points", "startBinding", "endBinding"];

function sameValue(left: unknown, right: unknown): boolean {
	if (typeof left === "number" && typeof right === "number")
		return Math.abs(left - right) <= GEOMETRY_TOLERANCE;
	if (Predicate.isObject(left) && Predicate.isObject(right)) {
		const keys = new Set([...Object.keys(left), ...Object.keys(right)]);
		return Array.every([...keys], (key) => sameValue(left[key], right[key]));
	}
	if (globalThis.Array.isArray(left) && globalThis.Array.isArray(right))
		return (
			left.length === right.length &&
			Array.every(left, (item, index) => sameValue(item, right[index]))
		);
	return (left ?? null) === (right ?? null);
}

function textContent(element: ExcalidrawElement): string | undefined {
	const text = element["originalText"] ?? element["text"];
	return typeof text === "string" ? String.trim(String.replace(text, /\s+/gu, " ")) : undefined;
}

function bindingTarget(binding: unknown): string | undefined {
	const target = Predicate.isObject(binding) ? binding["elementId"] : undefined;
	return typeof target === "string" ? target : undefined;
}

function matchesRender(
	element: ExcalidrawElement,
	rendered: ExcalidrawElement,
	derivedGeometry: boolean,
): boolean {
	if (element.type !== rendered.type) return false;
	if (!Array.every(STYLE_KEYS, (key) => sameValue(element[key], rendered[key]))) return false;
	if (textContent(element) !== textContent(rendered)) return false;
	if (element.type === "arrow" || element.type === "line") {
		if (
			bindingTarget(element["startBinding"]) !== bindingTarget(rendered["startBinding"]) ||
			bindingTarget(element["endBinding"]) !== bindingTarget(rendered["endBinding"])
		)
			return false;
		return (
			derivedGeometry || Array.every(ROUTE_KEYS, (key) => sameValue(element[key], rendered[key]))
		);
	}
	// Excalidraw places and sizes bound text from its container and its words.
	if (element.type === "text") {
		if (derivedGeometry || typeof element["containerId"] === "string") return true;
		return sameValue(element["x"], rendered["x"]) && sameValue(element["y"], rendered["y"]);
	}
	return Array.every(["roundness", "x", "y", "width", "height"], (key) =>
		sameValue(element[key], rendered[key]),
	);
}

/**
 * Whether the edited document's render reproduces the canvas, element by element and
 * in the same stacking order. The render reroutes arrows joined to a dragged step and
 * moves their labels, so only their stroke, arrowheads and ends must match.
 */
function canvasMatchesRender(
	canvas: readonly ExcalidrawElement[],
	rendered: readonly ExcalidrawElement[],
	edits: readonly FlowchartEdit[],
): boolean {
	const live = Array.filter(canvas, (element) => element["isDeleted"] !== true);
	if (live.length !== rendered.length) return false;
	const dragged = new Set(
		Array.flatMap(edits, (edit) =>
			edit.op === "set" && edit.nodes
				? Array.flatMap(Object.entries(edit.nodes), ([id, change]) =>
						Predicate.isObject(change) && "position" in change ? [`node:${id}`] : [],
					)
				: [],
		),
	);
	const rerouted = new Set(
		Array.flatMap(live, (element) =>
			element.type === "arrow" &&
			Array.some(
				[bindingTarget(element["startBinding"]), bindingTarget(element["endBinding"])],
				(target) => target !== undefined && dragged.has(target),
			)
				? [element.id]
				: [],
		),
	);
	return Array.every(live, (element, index) => {
		const counterpart = rendered[index];
		if (!counterpart || counterpart.id !== element.id) return false;
		const label = String.endsWith(element.id, ":label")
			? String.slice(element.id, 0, -":label".length)
			: undefined;
		const derived =
			rerouted.has(element.id) ||
			(label !== undefined && rerouted.has(label)) ||
			(typeof element["containerId"] === "string" && rerouted.has(element["containerId"]));
		return matchesRender(element, counterpart, derived);
	});
}

export const StudioFlowchartCanvasEditsLive = Layer.effect(
	StudioFlowchartCanvasEdits,
	Effect.gen(function* () {
		const build = yield* Effect.context<ArtifactStorage | BuildRuntimeEnvironment>();
		const storage = Context.get(build, ArtifactStorage);
		const storageFailed = (artifactId: string) => (error: ArtifactStorageError) =>
			StudioSourceArtifactError.make({
				artifactId,
				cause: error,
				code: "storage_failed",
				message: `Flowchart artifact "${artifactId}" could not be read.`,
				status: 500,
			});

		const readFormat = (artifactId: string, format: "document" | "scene") =>
			storage.read(artifactId, format).pipe(
				Effect.mapError(storageFailed(artifactId)),
				Effect.map((stored) => stored?.data),
			);

		// With no saved drawing, the editor opened the artifact's own scene.
		const generatedCanvas = Effect.fn("studioPersistence.flowchartCanvas.generated")(function* (
			artifactId: string,
		) {
			const scene = Schema.decodeUnknownOption(CanvasSpec)(yield* readFormat(artifactId, "scene"));
			return Option.isSome(scene) ? convertSceneToExcalidraw(scene.value).elements : undefined;
		});

		const applyCanvasEdits = Effect.fn("studioPersistence.flowchartCanvas.apply")(function* ({
			artifactId,
			canvas,
			openedDrawing,
		}: Parameters<StudioFlowchartCanvasEditsShape["applyCanvasEdits"]>[0]) {
			const document = Schema.decodeUnknownOption(StoredFlowchartDocumentSchema)(
				yield* readFormat(artifactId, "document"),
			);
			if (Option.isNone(document)) return artifactId;
			const opened = (yield* openedDrawing)?.elements ?? (yield* generatedCanvas(artifactId));
			if (!opened) return artifactId;
			const elements = yield* decodeElements(canvas.elements).pipe(Effect.orDie);
			const { edits, unrecognizedElements } = flowchartEditsFromExcalidraw(
				document.value.spec,
				elements,
				yield* decodeElements(opened).pipe(Effect.orDie),
			);
			// The drawing keeps anything the document cannot hold, so the document is
			// left alone rather than made canonical for only part of the canvas.
			if (edits.length === 0 || unrecognizedElements.length > 0) return artifactId;
			const edited = yield* editFlowchart({
				artifactId,
				edits,
				options: { inlineArtifacts: [] },
			}).pipe(Effect.provideContext(build));
			if (edited.ok) {
				const editedArtifactId = edited.artifact.artifactId;
				const rendered = yield* generatedCanvas(editedArtifactId);
				if (rendered && canvasMatchesRender(elements, rendered, edits)) return editedArtifactId;
				yield* Effect.logInfo("Studio canvas holds changes its flowchart document cannot", {
					artifactId,
				});
				return artifactId;
			}
			if (edited.status === "storage_failed")
				return yield* StudioSourceArtifactError.make({
					artifactId,
					code: "storage_failed",
					message: `Flowchart artifact "${artifactId}" could not be edited.`,
					status: 500,
				});
			yield* Effect.logWarning("Studio canvas edits left the flowchart document unchanged", {
				artifactId,
				status: edited.status,
			});
			return artifactId;
		});

		return StudioFlowchartCanvasEdits.of({ applyCanvasEdits });
	}),
);
