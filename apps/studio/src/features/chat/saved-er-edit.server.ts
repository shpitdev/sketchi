import "@tanstack/react-start/server-only";
import { ArtifactStorage, buildFamily, buildResponse } from "@sketchi/diagrams/build";
import { type ErDocument, normalizeEr } from "@sketchi/diagrams/families/er/document";
import { families } from "@sketchi/diagrams/family-registry";
import { createId } from "@sketchi/observability";
import { Cause, Effect, Predicate, Schema } from "effect";
import { Response } from "effect/ai";

import { correctFieldTypes } from "./er-field-types.server";
import { joinsFewPairs } from "./er-reply.server";
import { withStatedCardinalities } from "./sentence-cardinalities.server";
import { removeExtraPrimaryKeys } from "./studio-build-policy.server";
import {
	makeStudioBuildToolExecutor,
	makeStudioBuildTurn,
	studioTurnOutcome,
} from "./studio-build-tool.server";
import { type StudioRequestResult } from "./studio-model-result";

const er = families.find((family) => family.type === "er");

/** The document Studio stored for the latest build, if that is an ER diagram. The chat only names it. */
export const savedErDocument = Effect.fn("playground.chat.erEdit.read")(
	function* (builds: readonly { readonly tool: string; readonly result: StudioRequestResult }[]) {
		const latest = builds.findLast(({ result }) => result.ok);
		const artifactId = latest?.result.artifactId;
		if (!er || !artifactId || latest?.tool !== er.docs.toolName) return undefined;
		const stored = yield* (yield* ArtifactStorage).read(artifactId, "document");
		const document = Predicate.isObject(stored?.data) ? stored.data : undefined;
		if (document?.["type"] !== er.type) return undefined;
		return (yield* er.decode({ spec: document["spec"] })).spec;
	},
	Effect.catchCause((cause) =>
		Cause.hasInterrupts(cause)
			? Effect.interrupt
			: Effect.as(
					Effect.logWarning("Studio could not read the saved ER diagram.", cause),
					undefined,
				),
	),
);

/**
 * Builds a change that only restates cardinalities from the stored diagram, without the model: it
 * may refuse such a change or put it on the wrong ends. Undefined leaves the turn to the model.
 */
export const editSavedErDiagram = Effect.fn("playground.chat.erEdit")(
	function* (stored: ErDocument | undefined, userMessages: readonly string[]) {
		if (!er || !stored) return undefined;
		const typed = correctFieldTypes(stored, undefined, userMessages);
		const { spec: document, issues: keyIssues } = removeExtraPrimaryKeys(typed.spec, userMessages);
		const issues = [...typed.issues, ...keyIssues];
		const diagram = withStatedCardinalities(userMessages, normalizeEr(document));
		if (!diagram || !joinsFewPairs(diagram)) return undefined;

		const spec = {
			...document,
			relationships: document.relationships.map((relationship, index) => ({
				...relationship,
				fromCardinality:
					diagram.relationships[index]?.fromCardinality ?? relationship.fromCardinality,
				toCardinality: diagram.relationships[index]?.toCardinality ?? relationship.toCardinality,
			})),
		};
		const turn = yield* makeStudioBuildTurn();
		const { execute } = yield* makeStudioBuildToolExecutor({
			decode: er.decode,
			build: (input) => buildResponse(buildFamily(er)(input)),
			rejected: (issue) => ({
				ok: false as const,
				status: "quality_failed" as const,
				issues: [issue],
			}),
			ground: (input) => ({ input, issues }),
			operation: er.operation,
			turn,
		});
		const result = yield* execute({ spec });
		if (!result.ok) return undefined;
		const call = { id: createId("edit"), name: er.docs.toolName, providerExecuted: false };
		const parts: readonly Response.AnyPart[] = [
			Response.makePart("tool-call", { ...call, params: { spec } }),
			Response.toolResultPart({
				...call,
				isFailure: false,
				result,
				encodedResult: yield* Schema.encodeEffect(er.contracts.output)(result),
				preliminary: false,
			}),
		];
		return { parts, outcome: studioTurnOutcome(turn) };
	},
	Effect.catchCause((cause) =>
		Cause.hasInterrupts(cause)
			? Effect.interrupt
			: Effect.as(Effect.logWarning("Studio left an ER edit to the model.", cause), undefined),
	),
);
