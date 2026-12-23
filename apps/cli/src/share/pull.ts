import { applyFlowchartEdits } from "@sketchi/diagrams/families/flowchart/edits";
import { flowchartEditsFromExcalidraw } from "@sketchi/diagrams/families/flowchart/excalidraw-edits";
import { ExcalidrawFile, type ExcalidrawElement } from "@sketchi/drawing/excalidraw";
import { Effect, Option, Schema } from "effect";

import { DiagramBuilder } from "../builder";
import type { BuiltDiagram, StoredDiagram } from "../contracts";
import { encodeJson, validateStorageId } from "../document";
import { CliShareError } from "../errors";
import { CliImageRenderer } from "../render/image-renderer";
import { editsExplainCanvas } from "./canvas-changes";
import { canvasCameFrom } from "./canvas-source";
import { ExcalidrawShare } from "./excalidraw";
import { validateShareScene } from "./protocol";
import { decodeSharedScene, restoredFile } from "./restored-file";
import { exportedDrawing } from "../store/exported-drawing";
import { DiagramStore } from "../store/service";

function unsupportedPulledScene(error: { readonly message: string }): CliShareError {
	return CliShareError.make({
		code: "unsupported_scene",
		message: "The pulled Excalidraw scene cannot be rendered safely.",
		hint: "Use a supported, renderable Excalidraw scene and retry.",
		details: [error.message],
	});
}

export interface PullTarget {
	readonly id: string;
	readonly observed: StoredDiagram;
}

export const preflightPullTarget = Effect.fn("sketchi.cli.preflightPullTarget")(function* (
	diagramId: string,
) {
	const id = yield* validateStorageId(diagramId);
	const store = yield* DiagramStore;
	const observed = yield* store.show(id);
	return { id, observed } satisfies PullTarget;
});

const decodeStoredExcalidraw = Schema.decodeUnknownOption(Schema.fromJsonString(ExcalidrawFile));

type PulledFlowchart =
	| { readonly _tag: "Detach" }
	| { readonly _tag: "Unchanged" }
	| { readonly _tag: "Edited"; readonly diagram: BuiltDiagram };

const detach: PulledFlowchart = { _tag: "Detach" };

/**
 * The stored rendering, with a label in its exported form only where the pulled label is bound to
 * the same arrow. Links shared before exports bound labels still hold them loose, as stored.
 */
function storedRenderingWithPulledLabelBindings(
	stored: ReadonlyArray<ExcalidrawElement>,
	exported: ReadonlyArray<ExcalidrawElement>,
	pulled: ReadonlyArray<ExcalidrawElement>,
): ReadonlyArray<ExcalidrawElement> {
	const exportedById = new Map(exported.map((element) => [element.id, element]));
	const pulledById = new Map(pulled.map((element) => [element.id, element]));
	return stored.map((element) => {
		const label = exportedById.get(element.id);
		if (!label || label["containerId"] === element["containerId"]) return element;
		return pulledById.get(element.id)?.["containerId"] === label["containerId"] ? label : element;
	});
}

/**
 * Reads the pulled canvas as flowchart edits against the render it came from. The record stays
 * canonical only when the canvas started from the current revision and the edits account for
 * every change on it.
 */
const flowchartFromPulledCanvas = Effect.fn("sketchi.cli.pull.flowchartFromCanvas")(function* (
	target: PullTarget,
	pulled: ExcalidrawFile,
) {
	const { observed } = target;
	if (observed.authority !== "canonical" || observed.document.type !== "flowchart") return detach;
	const revision = observed.manifest.revision;
	if (!canvasCameFrom(pulled.elements, { diagramId: target.id, revision })) return detach;
	const store = yield* DiagramStore;
	const builder = yield* DiagramBuilder;
	const source = yield* store.readExportSource(target.id, "excalidraw");
	if (source._tag !== "StoredArtifact" || source.revision !== revision) return detach;
	const stored = decodeStoredExcalidraw(new TextDecoder().decode(source.bytes));
	if (Option.isNone(stored)) return detach;
	const rendered = storedRenderingWithPulledLabelBindings(
		restoredFile(stored.value).elements,
		restoredFile(exportedDrawing(stored.value, source.authority)).elements,
		pulled.elements,
	);
	const spec = observed.document.spec;
	const read = flowchartEditsFromExcalidraw(spec, pulled.elements, rendered);
	if (read.unrecognizedElements.length > 0) return detach;
	if (!editsExplainCanvas(rendered, pulled.elements, read.edits)) return detach;
	if (read.edits.length === 0) return { _tag: "Unchanged" } satisfies PulledFlowchart;
	const edited = applyFlowchartEdits(spec, read.edits);
	if (!edited.ok) return detach;
	const built = yield* builder
		.build({ type: "flowchart", spec: edited.document })
		.pipe(Effect.option);
	return Option.match(built, {
		onNone: () => detach,
		onSome: (diagram): PulledFlowchart => ({ _tag: "Edited", diagram }),
	});
});

export const pullIntoStore = Effect.fn("sketchi.cli.pullIntoStore")(function* (
	target: PullTarget,
	suppliedLink: string,
) {
	const id = target.id;
	const store = yield* DiagramStore;
	const sharing = yield* ExcalidrawShare;
	const renderer = yield* CliImageRenderer;
	const raw = yield* sharing.pull(suppliedLink);
	yield* validateShareScene(raw);
	const pulled = yield* decodeSharedScene(raw).pipe(
		Effect.map(restoredFile),
		Effect.mapError(unsupportedPulledScene),
	);
	yield* validateShareScene(pulled);
	yield* renderer.renderPng({ excalidraw: pulled }).pipe(Effect.mapError(unsupportedPulledScene));
	const flowchart = yield* flowchartFromPulledCanvas(target, pulled);
	const diagram =
		flowchart._tag === "Unchanged"
			? target.observed
			: flowchart._tag === "Edited"
				? yield* store.replaceWithCanonical(
						id,
						flowchart.diagram,
						target.observed.manifest.revision,
					)
				: yield* store.replaceWithDetached(
						id,
						new TextEncoder().encode(encodeJson(pulled)),
						target.observed.manifest.revision,
					);
	const sourceIdentity = "unverified" as const;
	return { diagram, sourceIdentity };
});
