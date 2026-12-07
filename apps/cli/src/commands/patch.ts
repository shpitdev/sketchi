import { renamedDocument } from "@sketchi/diagrams/patch/renamed-document";
import { Effect } from "effect";

import { DiagramBuilder } from "../builder";

import { resolveDiagramId } from "../diagram-catalog";
import { CliValidationError } from "../errors";
import { DiagramPatcher } from "../patch";
import { DiagramStore } from "../store/service";
import { Command, exclusiveInputSourceFlags, resolveInputSource } from "../terminal/effect-cli";
import { readPatchInput } from "../terminal/input";
import { runReported } from "../terminal/output";
import { storedData, summaryText } from "./present";
import { diagramIdArgument, rootCommand } from "./root";

export const patchCommand = Command.make(
	"patch",
	{
		diagramId: diagramIdArgument,
		...exclusiveInputSourceFlags("patch request"),
	},
	({ diagramId, fileInput, jsonInput }) =>
		Effect.gen(function* () {
			const { output } = yield* rootCommand;
			const source = yield* resolveInputSource({ fileInput, jsonInput });
			const patcher = yield* DiagramPatcher;
			const builder = yield* DiagramBuilder;
			const store = yield* DiagramStore;
			const operation = Effect.gen(function* () {
				const id = yield* resolveDiagramId(diagramId);
				const input = yield* readPatchInput(source);
				// A flowchart changes through its document; its drawing is never patched.
				const stored = yield* store.show(id);
				if (stored.document.type === "flowchart") {
					return yield* CliValidationError.make({
						message: `Diagram "${id}" is a flowchart, which is not patched.`,
						hint: `Change it with sketchi edit ${id} --json '{"edits":[...]}': colors, shapes, labels and steps are all edits.`,
						details: ["document.type"],
					});
				}
				const current = yield* store.readPatchSource(id);
				// A rename the family draws from its document rebuilds it, so the record stays canonical.
				const renamed =
					stored.authority === "canonical" && stored.document.type !== "canvas"
						? renamedDocument(stored.document, current.scene, input.operations)
						: undefined;
				// A rename the family or its layout refuses patches the scene, as before.
				const built = renamed
					? yield* builder.build(renamed).pipe(
							Effect.catchTags({
								CliBuildError: () => Effect.succeed(undefined),
								CliValidationError: () => Effect.succeed(undefined),
							}),
						)
					: undefined;
				if (built) return yield* store.edit(id, built, stored.manifest.revision);
				const artifacts = yield* patcher.patch(
					current.scene,
					input,
					`cli-patch-${id}-${String(current.revision + 1)}`,
				);
				return yield* store.commitPatch(id, current.revision, artifacts);
			});
			yield* runReported(
				"patch",
				output,
				operation,
				(diagram) => summaryText("patched", diagram),
				storedData,
			);
		}),
).pipe(
	Command.withDescription(
		"Apply Sketchi semantic setStyle, setDefaultStyle, setShape, translate, replaceText, or rerouteEdges operations to the current stored scene of any diagram but a flowchart, which changes with sketchi edit. The CLI owns source and requestId; input contains operations plus optional options or intent. The prior full revision is recoverable. A patch of only replaceText operations that rename mindmap topics, org-chart names, or sequence participants and messages changes document.json and lays the diagram out again, so the record stays canonical. Any other patch leaves document.json as unchanged provenance and makes the patched scene authoritative; edit is then blocked until a canonical revision is restored. This command is strictly offline.",
	),
	Command.withShortDescription("Apply semantic edits to a stored diagram."),
	Command.withExamples([
		{
			command:
				'sketchi patch launch-map --json \'{"operations":[{"op":"setStyle","selector":{"labels":["Product"]},"style":{"fillColor":"#dbeafe","strokeColor":"#2563eb","textColor":"#1e3a8a"}}]}\'',
			description: "Color a mindmap topic through its label.",
		},
		{
			command: "sketchi patch launch-map --file patch.json --output json",
			description: "Patch from a file, then export or restore the reported diagram revision.",
		},
	]),
);
