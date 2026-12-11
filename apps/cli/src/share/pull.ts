import { applyFlowchartEdits } from "@sketchi/diagrams/families/flowchart/edits";
import { flowchartEditsFromExcalidraw } from "@sketchi/diagrams/families/flowchart/excalidraw-edits";
import { ExcalidrawFile } from "@sketchi/drawing/excalidraw";
import { Effect, Option, Schema } from "effect";

import { DiagramBuilder } from "../builder";
import type { BuiltDiagram, StoredDiagram } from "../contracts";
import { encodeJson, validateStorageId } from "../document";
import { CliShareError } from "../errors";
import { CliPngRenderer, decodeRenderInput } from "../render/png-renderer";
import { editsExplainCanvas } from "./canvas-changes";
import { canvasCameFrom } from "./canvas-source";
import { ExcalidrawShare } from "./excalidraw";
import { validateShareScene } from "./protocol";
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
	const renderer = yield* CliPngRenderer;
	const source = yield* store.readExportSource(target.id, "excalidraw");
	if (source._tag !== "StoredArtifact" || source.revision !== revision) return detach;
	const stored = decodeStoredExcalidraw(new TextDecoder().decode(source.bytes));
	if (Option.isNone(stored)) return detach;
	const normalized = yield* renderer
		.normalizeExcalidraw(stored.value)
		.pipe(Effect.flatMap(decodeRenderInput), Effect.option);
	if (Option.isNone(normalized)) return detach;
	const rendered = normalized.value.elements;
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
	const renderer = yield* CliPngRenderer;
	const raw = yield* sharing.pull(suppliedLink);
	yield* validateShareScene(raw);
	const normalized = yield* renderer
		.normalizeExcalidraw(raw)
		.pipe(Effect.mapError(unsupportedPulledScene));
	yield* validateShareScene(normalized);
	const pulled = yield* decodeRenderInput(normalized).pipe(
		Effect.tap((excalidraw) => renderer.renderPng({ excalidraw })),
		Effect.mapError(unsupportedPulledScene),
	);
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
						new TextEncoder().encode(encodeJson(normalized)),
						target.observed.manifest.revision,
					);
	const sourceIdentity = "unverified" as const;
	return { diagram, sourceIdentity };
});
