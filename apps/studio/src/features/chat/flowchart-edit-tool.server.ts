import "@tanstack/react-start/server-only";
import { ArtifactStorage, type BuildRejection } from "@sketchi/diagrams/build";
import type { BuildIssue } from "@sketchi/diagrams/build/build-issue";
import { formatContractSchemaError, inputIssues } from "@sketchi/diagrams/build/request-issues";
import {
	flowchartBuild,
	type BuildFlowchartResult,
	type BuildFlowchartToolInput,
} from "@sketchi/diagrams/families/flowchart/build";
import {
	decodeFlowchartDocument,
	type FlowchartDocument,
} from "@sketchi/diagrams/families/flowchart/document/document-schemas";
import {
	applyFlowchartEdits,
	decodeFlowchartEdits,
	FlowchartEditsSchema,
} from "@sketchi/diagrams/families/flowchart/edits";
import { FLOWCHART_EDIT_RULES } from "@sketchi/diagrams/families/flowchart/rules";
import { familyForType } from "@sketchi/diagrams/family-registry";
import { Cause, Effect, Predicate, Ref, Result, Schema } from "effect";

import type { StudioBuildTurn } from "./studio-build-tool.server";
import { EDIT_FLOWCHART_TOOL, type StudioRequestResult } from "./studio-model-result";

const BUILD_FLOWCHART_TOOL = familyForType("flowchart").docs.toolName;
const FLOWCHART_TOOLS = [BUILD_FLOWCHART_TOOL, EDIT_FLOWCHART_TOOL];

export const editFlowchartTool = {
	studioInput: Schema.Struct({ edits: FlowchartEditsSchema }),
	docs: {
		toolName: EDIT_FLOWCHART_TOOL,
		toolDescription: [
			`Changes the flowchart already saved in this chat. Any other kind of diagram is changed with its own build tool, never with this one. Name only what changes; everything else stays as it is. ${FLOWCHART_EDIT_RULES.ops}`,
			FLOWCHART_EDIT_RULES.refs,
			FLOWCHART_EDIT_RULES.insertExample,
			"insert reroutes the arrow it names, so use it only when the user wants a node put on that arrow. To add a node between a part and another new part, set both and connect them; never insert into an arrow to some other part.",
			"A node's logo follows its label: when a new label names another product, leave icon out.",
			FLOWCHART_EDIT_RULES.colors,
		].join(" "),
	},
};

/** The flowchart that the latest turn with a drawing left, also when it drew another kind after it. */
export const savedFlowchartDocument = Effect.fn("playground.chat.flowchartEdit.read")(
	function* (
		builds: readonly {
			readonly tool: string;
			readonly turn: number;
			readonly result: StudioRequestResult;
		}[],
	) {
		const latest = builds.findLast(({ result }) => result.ok);
		const flowchart = builds.findLast(
			({ result, tool, turn }) =>
				result.ok && turn === latest?.turn && FLOWCHART_TOOLS.includes(tool),
		);
		const artifactId = flowchart?.result.artifactId;
		if (!artifactId) return undefined;
		const stored = yield* (yield* ArtifactStorage).read(artifactId, "document");
		const data = Predicate.isObject(stored?.data) ? stored.data : undefined;
		if (data?.["type"] !== "flowchart") return undefined;
		return {
			artifactId,
			document: yield* Effect.fromResult(decodeFlowchartDocument(data["spec"])),
		};
	},
	Effect.catchCause((cause) =>
		Cause.hasInterrupts(cause)
			? Effect.interrupt
			: Effect.as(
					Effect.logWarning("Studio could not read the saved flowchart.", cause),
					undefined,
				),
	),
);

function refusedEdit(issues: BuildIssue[]): BuildRejection<BuildFlowchartResult> {
	const result: BuildFlowchartResult = { ok: false, status: "invalid_input", issues };
	return { status: result.status, toResult: () => result };
}

function nothingToEdit(latestTool: string | undefined): BuildIssue {
	const otherTool = latestTool && !FLOWCHART_TOOLS.includes(latestTool) ? latestTool : undefined;
	return {
		code: "patch_source_unavailable",
		severity: "error",
		stage: "input",
		ref: { kind: "request", path: "edits" },
		message: otherTool
			? "The latest diagram in this chat is not a flowchart."
			: "This chat has no saved flowchart to edit.",
		hint: otherTool
			? `To change that diagram, call ${otherTool} with its complete spec.`
			: `Call ${BUILD_FLOWCHART_TOOL} with the complete spec.`,
	};
}

/** A logo left out for the old label says nothing about the new one. */
function withoutStaleLogoChoices(
	document: FlowchartDocument,
	edits: typeof FlowchartEditsSchema.Type,
): FlowchartDocument {
	const relabeled = new Set(
		edits.flatMap((edit) =>
			edit.op === "set"
				? Object.entries(edit.nodes ?? {}).flatMap(([id, change]) =>
						typeof change === "string" || change?.label !== undefined ? [id] : [],
					)
				: [],
		),
	);
	return {
		...document,
		nodes: Object.fromEntries(
			Object.entries(document.nodes).map(([id, node]) => {
				if (typeof node === "string" || node.icon !== null || !relabeled.has(id)) return [id, node];
				const { icon: _icon, ...rest } = node;
				return [id, rest];
			}),
		),
	};
}

/** Reads edits as the whole flowchart they make, so an edit is checked and drawn as a build is. */
export function decodeFlowchartEdit(
	turn: StudioBuildTurn,
	saved: FlowchartDocument | undefined,
	latestTool: string | undefined,
) {
	return (
		input: unknown,
	): Effect.Effect<BuildFlowchartToolInput, BuildRejection<BuildFlowchartResult>> =>
		Effect.gen(function* () {
			const edits = decodeFlowchartEdits(Predicate.isObject(input) ? input["edits"] : undefined);
			if (Result.isFailure(edits))
				return yield* Effect.fail(
					refusedEdit([...inputIssues(formatContractSchemaError(edits.failure))]),
				);
			const { accepted } = yield* Ref.get(turn.state);
			const flowchart = accepted.findLast(({ operation }) => operation === "buildFlowchart");
			const drawnThisTurn = flowchart && (flowchart.result as BuildFlowchartResult).normalizedSpec;
			const document = drawnThisTurn ?? saved;
			if (!document) return yield* Effect.fail(refusedEdit([nothingToEdit(latestTool)]));
			const edited = applyFlowchartEdits(
				withoutStaleLogoChoices(document, edits.success),
				edits.success,
			);
			if (!edited.ok)
				return yield* Effect.fail(
					refusedEdit(
						edited.issues.map(({ code, hint, message, path }) => ({
							code,
							severity: "error",
							stage: "input",
							ref: { kind: "diagram", path },
							message,
							hint,
						})),
					),
				);
			return yield* flowchartBuild.decode({ spec: edited.document });
		});
}
