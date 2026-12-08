import { Effect, Schema } from "effect";

import { createEditSession } from "./edit-session";
import { type EditabilityMetrics, measureEditability } from "./editability";
import { loadExcalidrawEditor, withoutHeldTimers } from "./excalidraw-editor";

class EditabilityError extends Schema.TaggedError<
	EditabilityError,
	{ readonly brand: unique symbol }
>()("EditabilityError", {
	cause: Schema.optionalKey(Schema.Defect()),
	message: Schema.String,
}) {}

export interface EditabilityUnavailable {
	readonly editUnavailable: string;
}

const failure = (reason: string) => (cause: unknown) =>
	EditabilityError.make({
		cause,
		message: `${reason}: ${cause instanceof Error ? cause.message : String(cause)}`,
	});

const bindsAnArrow = (elements: readonly unknown[]) =>
	elements.some((element) => {
		if (typeof element !== "object" || element === null) return false;
		const { type, startBinding, endBinding } = element as Record<string, unknown>;
		return type === "arrow" && Boolean(startBinding || endBinding);
	});

/**
 * Metrics, never a check: a scene the editor can't open or edit leaves them out, with the reason as
 * `editUnavailable`, and the sample keeps its result.
 */
export const editabilityMetrics = Effect.fn("diagramScenarios.editabilityMetrics")(
	function* (elements: readonly unknown[]) {
		if (!bindsAnArrow(elements)) return { editBoundRoutes: 0 } satisfies EditabilityMetrics;
		const editor = yield* Effect.tryPromise({
			try: () => loadExcalidrawEditor(),
			catch: failure("Unable to load Excalidraw's editor"),
		});
		return yield* Effect.try({
			try: (): EditabilityMetrics =>
				withoutHeldTimers(() => measureEditability(createEditSession(editor), elements)),
			catch: failure("Unable to edit the scene in Excalidraw"),
		});
	},
	Effect.catch((error): Effect.Effect<EditabilityUnavailable> =>
		Effect.succeed({ editUnavailable: error.message }),
	),
);
