import { applyFlowchartEdits } from "@sketchi/diagrams/families/flowchart/edits";
import { flowchartEditsFromExcalidraw } from "@sketchi/diagrams/families/flowchart/excalidraw-edits";
import { ExcalidrawFile } from "@sketchi/drawing/excalidraw";
import { Effect, Option, Schema } from "effect";

import { DiagramBuilder } from "../builder";
import type { StoredDiagram } from "../contracts";
import { encodeJson, validateStorageId } from "../document";
import { CliShareError } from "../errors";
import { CliPngRenderer, decodeRenderInput } from "../render/png-renderer";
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

/**
 * Reads the pulled canvas as flowchart edits against the render it came from. Returns the
 * rebuilt diagram only when every live element maps to the flowchart and the edits build.
 */
const flowchartFromPulledCanvas = Effect.fn("sketchi.cli.pull.flowchartFromCanvas")(function* (
	target: PullTarget,
	pulled: ExcalidrawFile,
) {
	const { observed } = target;
	if (observed.authority !== "canonical" || observed.document.type !== "flowchart")
		return Option.none();
	const store = yield* DiagramStore;
	const builder = yield* DiagramBuilder;
	const source = yield* store.readExportSource(target.id, "excalidraw");
	if (source._tag !== "StoredArtifact") return Option.none();
	const rendered = decodeStoredExcalidraw(new TextDecoder().decode(source.bytes));
	if (Option.isNone(rendered)) return Option.none();
	const spec = observed.document.spec;
	const read = flowchartEditsFromExcalidraw(spec, pulled.elements, rendered.value.elements);
	if (read.unrecognizedElements.length > 0) return Option.none();
	const edited = read.edits.length === 0 ? undefined : applyFlowchartEdits(spec, read.edits);
	if (edited && !edited.ok) return Option.none();
	return yield* builder
		.build({ type: "flowchart", spec: edited ? edited.document : spec })
		.pipe(Effect.option);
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
	const diagram = Option.isSome(flowchart)
		? yield* store.replaceWithCanonical(id, flowchart.value, target.observed.manifest.revision)
		: yield* store.replaceWithDetached(
				id,
				new TextEncoder().encode(encodeJson(normalized)),
				target.observed.manifest.revision,
			);
	const sourceIdentity = "unverified" as const;
	return { diagram, sourceIdentity };
});
