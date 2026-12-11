import "@tanstack/react-start/server-only";

import { CanvasSpec } from "@sketchi/drawing";
import { convertSceneToExcalidraw, ExcalidrawElement } from "@sketchi/drawing/excalidraw";
import {
	ArtifactStorage,
	BuildRuntimeEnvironment,
	editFlowchart,
	flowchartEditsFromExcalidraw,
	StoredFlowchartDocumentSchema,
} from "@sketchi/diagrams/flowchart";
import { Array, Cause, Context, Effect, Layer, Option, Predicate, Schema, String } from "effect";

import type { StudioDrawing } from "./contracts";

export interface StudioFlowchartCanvasEditsShape {
	/**
	 * Returns the artifact whose flowchart document matches the saved canvas. That is
	 * `artifactId` itself unless the canvas holds flowchart edits and rendering the
	 * edited document reproduces the canvas. Never fails: the drawing is saved either way.
	 */
	readonly applyCanvasEdits: (input: {
		readonly artifactId: string;
		readonly canvas: StudioDrawing;
		/** The last saved drawing, the canvas the editor opened; undefined when unreadable. */
		readonly openedDrawing: Effect.Effect<StudioDrawing | undefined>;
	}) => Effect.Effect<string>;
}

export class StudioFlowchartCanvasEdits extends Context.Service<
	StudioFlowchartCanvasEdits,
	StudioFlowchartCanvasEditsShape
>()("@sketchi/studio/projects/StudioFlowchartCanvasEdits") {}

const decodeElements = Schema.decodeUnknownOption(Schema.Array(ExcalidrawElement));

const GEOMETRY_TOLERANCE = 1;
const BINDING_TOLERANCE = 0.01;
// Style values are compared exactly, allowing only floating-point noise.
const STYLE_TOLERANCE = 1e-6;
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
	"lineHeight",
	"autoResize",
];

function sameValue(left: unknown, right: unknown, tolerance: number): boolean {
	if (typeof left === "number" && typeof right === "number")
		return Math.abs(left - right) <= tolerance;
	if (Predicate.isObject(left) && Predicate.isObject(right)) {
		const keys = new Set([...Object.keys(left), ...Object.keys(right)]);
		return Array.every([...keys], (key) => sameValue(left[key], right[key], tolerance));
	}
	if (globalThis.Array.isArray(left) && globalThis.Array.isArray(right))
		return (
			left.length === right.length &&
			Array.every(left, (item, index) => sameValue(item, right[index], tolerance))
		);
	return (left ?? null) === (right ?? null);
}

const sameKeys = (
	left: ExcalidrawElement,
	right: ExcalidrawElement,
	keys: readonly string[],
	tolerance: number,
) => Array.every(keys, (key) => sameValue(left[key], right[key], tolerance));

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
	if (!sameKeys(element, rendered, STYLE_KEYS, STYLE_TOLERANCE)) return false;
	if (textContent(element) !== textContent(rendered)) return false;
	if (element.type === "arrow" || element.type === "line") {
		if (
			bindingTarget(element["startBinding"]) !== bindingTarget(rendered["startBinding"]) ||
			bindingTarget(element["endBinding"]) !== bindingTarget(rendered["endBinding"])
		)
			return false;
		return (
			derivedGeometry ||
			(sameKeys(element, rendered, ["elbowed", "roundness"], STYLE_TOLERANCE) &&
				sameKeys(element, rendered, ["x", "y", "points"], GEOMETRY_TOLERANCE) &&
				sameKeys(element, rendered, ["startBinding", "endBinding"], BINDING_TOLERANCE))
		);
	}
	// Excalidraw places and sizes bound text from its container and its words.
	if (element.type === "text") {
		if (derivedGeometry || typeof element["containerId"] === "string") return true;
		return sameKeys(element, rendered, ["x", "y"], GEOMETRY_TOLERANCE);
	}
	return (
		sameKeys(element, rendered, ["roundness"], STYLE_TOLERANCE) &&
		sameKeys(element, rendered, ["x", "y", "width", "height"], GEOMETRY_TOLERANCE)
	);
}

/**
 * Whether the edited document's render reproduces the canvas, element by element and
 * in the same stacking order. The render routes arrows joined to a pinned step itself,
 * while the canvas keeps Excalidraw's arrows, so for those arrows and their labels only
 * stroke, arrowheads and ends must match.
 */
function canvasMatchesRender(
	canvas: readonly ExcalidrawElement[],
	rendered: readonly ExcalidrawElement[],
	pinnedSteps: ReadonlySet<string>,
): boolean {
	const live = Array.filter(canvas, (element) => element["isDeleted"] !== true);
	if (live.length !== rendered.length) return false;
	const rerouted = new Set(
		Array.flatMap(live, (element) =>
			element.type === "arrow" &&
			Array.some(
				[bindingTarget(element["startBinding"]), bindingTarget(element["endBinding"])],
				(target) => target !== undefined && pinnedSteps.has(target),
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
		const readFormat = (artifactId: string, format: "document" | "scene") =>
			storage.read(artifactId, format).pipe(Effect.map((stored) => stored?.data));

		// With no saved drawing, the editor opened the artifact's own scene.
		const generatedCanvas = Effect.fn("studioPersistence.flowchartCanvas.generated")(function* (
			artifactId: string,
		) {
			const scene = Schema.decodeUnknownOption(CanvasSpec)(yield* readFormat(artifactId, "scene"));
			return Option.isSome(scene) ? convertSceneToExcalidraw(scene.value).elements : undefined;
		});

		const editedArtifact = Effect.fn("studioPersistence.flowchartCanvas.edit")(function* ({
			artifactId,
			canvas,
			openedDrawing,
		}: Parameters<StudioFlowchartCanvasEditsShape["applyCanvasEdits"]>[0]) {
			const document = Schema.decodeUnknownOption(StoredFlowchartDocumentSchema)(
				yield* readFormat(artifactId, "document"),
			);
			if (Option.isNone(document)) return artifactId;
			const opened = (yield* openedDrawing)?.elements ?? (yield* generatedCanvas(artifactId));
			const elements = decodeElements(canvas.elements);
			const openedElements = decodeElements(opened);
			if (Option.isNone(elements) || Option.isNone(openedElements)) return artifactId;
			const { edits, unrecognizedElements } = flowchartEditsFromExcalidraw(
				document.value.spec,
				elements.value,
				openedElements.value,
			);
			// The drawing keeps anything the document cannot hold, so the document is
			// left alone rather than made canonical for only part of the canvas.
			if (edits.length === 0 || unrecognizedElements.length > 0) return artifactId;
			const edited = yield* editFlowchart({
				artifactId,
				edits,
				options: { inlineArtifacts: [] },
			}).pipe(Effect.provideContext(build));
			if (!edited.ok) {
				yield* Effect.logWarning("Studio canvas edits left the flowchart document unchanged", {
					artifactId,
					status: edited.status,
				});
				return artifactId;
			}
			const editedId = edited.artifact.artifactId;
			const editedDocument = Schema.decodeUnknownOption(StoredFlowchartDocumentSchema)(
				yield* readFormat(editedId, "document"),
			);
			const rendered = yield* generatedCanvas(editedId);
			if (Option.isSome(editedDocument) && rendered) {
				const pinnedSteps = new Set(
					Array.flatMap(Object.entries(editedDocument.value.spec.nodes), ([id, node]) =>
						Predicate.isObject(node) && node["position"] ? [`node:${id}`] : [],
					),
				);
				if (canvasMatchesRender(elements.value, rendered, pinnedSteps)) return editedId;
			}
			yield* Effect.logInfo("Studio canvas holds changes its flowchart document cannot", {
				artifactId,
			});
			return artifactId;
		});

		const applyCanvasEdits = (
			input: Parameters<StudioFlowchartCanvasEditsShape["applyCanvasEdits"]>[0],
		) =>
			editedArtifact(input).pipe(
				Effect.catchCause((cause) =>
					Cause.hasInterruptsOnly(cause)
						? Effect.interrupt
						: Effect.logWarning("Studio canvas edits could not be read", { cause }).pipe(
								Effect.as(input.artifactId),
							),
				),
			);

		return StudioFlowchartCanvasEdits.of({ applyCanvasEdits });
	}),
);
