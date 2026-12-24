import { Order as Ord, Array as Arr, Effect, Schema, Context } from "effect";
import { Tool, Toolkit, Prompt } from "effect/ai";
import { families, familyForType, type DiagramFamily } from "@sketchi/diagrams/family-registry";
import { type OfferedLogo } from "@sketchi/diagram-generation/offered-logos";
import "@tanstack/react-start/server-only";
import { buildResponse, buildFamily } from "@sketchi/diagrams/build";
import type { BuildIssue } from "@sketchi/diagrams/build/build-issue";
import type { ErDiagram } from "@sketchi/diagrams/families/er/document";
import type { FlowchartDocument } from "@sketchi/diagrams/families/flowchart/document/document-schemas";
import { toCodeModeJsonSchema } from "@sketchi/diagrams/build/json-schema-export";
import { decodeFlowchartEdit, editFlowchartTool } from "./flowchart-edit-tool.server";
import {
	makeStudioErToolExecutor,
	makeStudioFlowchartToolExecutor,
	makeStudioSequenceToolExecutor,
	wantsRebuild,
} from "./studio-build-policy.server";
import { makeStudioBuildToolExecutor, type StudioBuildTurn } from "./studio-build-tool.server";
import { EDIT_FLOWCHART_TOOL, studioModelResult } from "./studio-model-result";
const ACCEPTED_REPLY =
	"If the user's message asks for another diagram that you have not drawn, draw it now, under a title of its own. Otherwise the user is looking at the drawing: answer in at most two short sentences. Begin with what you assumed, left out or could not do. Never say that it is drawn, saved, set or ready, and never list what it shows.";

const REFUSED_EDIT_NEXT =
	"Nothing changed and no node was added. Send every edit of this call again in one call, corrected.";

/** A call refused by the turn itself, such as one past the last attempt, is "quality_failed". */
const isRepairable = (output: {
	readonly ok: boolean;
	readonly status?: string;
	readonly issues: readonly BuildIssue[];
}) =>
	!output.ok &&
	(output.status === "invalid_input" || output.status === "invalid_flowchart") &&
	!Arr.some(output.issues, ({ code }) => code === "patch_source_unavailable");

function buildTool<
	Output extends {
		readonly ok: boolean;
		readonly status?: string;
		readonly issues: readonly BuildIssue[];
	},
	R,
>(
	family: {
		readonly studioInput: Schema.Top;
		readonly contracts: { readonly output: Schema.Codec<Output, unknown> };
		readonly docs: { readonly toolDescription: string; readonly toolName: string };
	},
	executor: { readonly execute: (input: unknown) => Effect.Effect<Output, never, R> },
) {
	const tool = Tool.dynamic(family.docs.toolName, {
		description: family.docs.toolDescription,
		// Send the canonical tool schema as written; the executor owns preparation and validation.
		parameters: toCodeModeJsonSchema(family.studioInput),
		success: family.contracts.output,
		toModelOutput: (output) => [
			Prompt.makePart("text", {
				// @effect-diagnostics-next-line schemaSync:off -- Tool.toModelOutput is synchronous and the compact result is JSON-safe.
				text: Schema.encodeSync(Schema.fromJsonString(Schema.Unknown))({
					...studioModelResult(output),
					...(output.ok && !wantsRebuild(output.issues) ? { reply: ACCEPTED_REPLY } : {}),
					...(family.docs.toolName === EDIT_FLOWCHART_TOOL && isRepairable(output)
						? { next: REFUSED_EDIT_NEXT }
						: {}),
				}),
			}),
		],
	});
	const toolkit = Toolkit.make(tool);
	return Effect.gen(function* () {
		const context = yield* Effect.context<R>();
		const handlers = yield* toolkit.toHandlers({
			[tool.name]: (input: unknown) => executor.execute(input).pipe(Effect.provide(context)),
		});
		return { toolkit, handlers };
	});
}
function makeStudioFamilyTool(
	family: DiagramFamily,
	options: {
		readonly turn: StudioBuildTurn;
		readonly logos: readonly OfferedLogo[];
		readonly request: string;
		readonly userMessages: readonly string[];
		readonly savedErDiagram: ErDiagram | undefined;
	},
) {
	return Effect.gen(function* () {
		if (family.type === "flowchart") {
			const executor = yield* makeStudioFlowchartToolExecutor(
				(input) => buildResponse(buildFamily(family)(input)),
				options,
			);
			return yield* buildTool(family, executor);
		}
		if (family.type === "sequence") {
			const executor = yield* makeStudioSequenceToolExecutor(
				(input) => buildResponse(buildFamily(family)(input)),
				options,
			);
			return yield* buildTool(family, executor);
		}
		if (family.type === "er") {
			const executor = yield* makeStudioErToolExecutor(
				family,
				(input) => buildResponse(buildFamily(family)(input)),
				options,
			);
			return yield* buildTool(family, executor);
		}
		const executor = yield* makeStudioFamilyExecutor(
			family,
			(input) => buildResponse(buildFamily(family)(input)),
			options,
		);
		return yield* buildTool(family, executor);
	});
}
export const makeStudioFamilyTools = Effect.fn("playground.chat.familyTools")(function* (options: {
	readonly turn: StudioBuildTurn;
	readonly logos: readonly OfferedLogo[];
	readonly request: string;
	readonly userMessages: readonly string[];
	readonly savedErDiagram: ErDiagram | undefined;
	readonly savedFlowchart: FlowchartDocument | undefined;
	readonly latestTool: string | undefined;
}) {
	const flowchart = familyForType("flowchart");
	const editExecutor = yield* makeStudioFlowchartToolExecutor(
		(input) => buildResponse(buildFamily(flowchart)(input)),
		{
			...options,
			decodeEdit: decodeFlowchartEdit(options.turn, options.savedFlowchart, options.latestTool),
		},
	);
	const editTool = yield* buildTool(
		{ ...editFlowchartTool, contracts: flowchart.contracts },
		editExecutor,
	);
	const familyTools = yield* Effect.forEach(
		Arr.sort(
			families,
			Ord.make((left: DiagramFamily, right: DiagramFamily) =>
				Ord.Number(left.docs.studioOrder, right.docs.studioOrder),
			),
		),
		(family) => makeStudioFamilyTool(family, options),
	);
	// Offered before there is anything to edit: the tools open the cached prompt, so a list that
	// grew after the first drawing would rewrite that cache in every chat.
	const entries = [...familyTools, editTool];
	return yield* Toolkit.merge(...Arr.map(entries, (entry) => entry.toolkit)).pipe(
		Effect.provide(Context.mergeAll(...Arr.map(entries, (entry) => entry.handlers))),
	);
});

type PlainFamily = Exclude<
	DiagramFamily,
	{
		readonly type: "er" | "flowchart" | "sequence";
	}
>;
type PlainFamilyResult = PlainFamily["contracts"]["output"]["Type"];
function makeStudioFamilyExecutor<E, R>(
	family: PlainFamily,
	build: (input: unknown) => Effect.Effect<PlainFamilyResult, E, R>,
	options: {
		readonly turn?: StudioBuildTurn;
	} = {},
) {
	return makeStudioBuildToolExecutor<PlainFamily["request"]["Type"], PlainFamilyResult, E, R>({
		decode: family.decode,
		build,
		operation: family.operation,
		...options,
		rejected: (issue) => ({ ok: false, status: "quality_failed", issues: [issue] }),
	});
}
