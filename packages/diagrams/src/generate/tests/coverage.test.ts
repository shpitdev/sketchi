import { describe, expect, it } from "@effect/vitest";
import { Effect } from "effect";

import { candidateFromText } from "../parse-answer";
import { type DiagramGenerationRequest } from "../generation-request";
import { runDiagramGenerationWithPolicy } from "../run-generation";

describe("the coverage repair", () => {
	const request = "flowchart: push code → build image → test → ship to production";
	const answer = (nodes: [string, string][], edges: [string, string][]) =>
		JSON.stringify({
			title: "Deploy",
			diagram: { id: "deploy", type: "flowchart", nodes: Object.fromEntries(nodes), edges },
		});
	const nodes: [string, string][] = [
		["push", "Push code"],
		["build", "Build image"],
		["test", "Test"],
		["ship", "Ship to production"],
	];
	const complete = answer(nodes, [
		["push", "build"],
		["build", "test"],
		["test", "ship"],
	]);
	// Test leads nowhere: the request's test → ship is missing.
	const missesTestToShip = answer(nodes, [
		["push", "build"],
		["build", "test"],
		["build", "ship"],
	]);
	const dropsTest = answer(
		nodes.filter(([id]) => id !== "test"),
		[
			["push", "build"],
			["build", "ship"],
		],
	);
	const run = (texts: string[], maxRepairAttempts = 2) => {
		const seen: DiagramGenerationRequest[] = [];
		return runDiagramGenerationWithPolicy(
			(attempt) => {
				const text = texts[seen.length];
				seen.push(attempt);
				return text === undefined
					? Effect.die(new Error("Unexpected call."))
					: Effect.succeed(candidateFromText({ model: "m", provider: "fixture", text }));
			},
			{ model: "m", prompt: { id: "x", request } },
			"fixture",
			{
				concurrency: 1,
				maxRepairAttempts,
				maxRetries: 0,
				requestTimeoutMs: 1_000,
				retryDelayMs: 1,
				totalTimeoutMs: 10_000,
			},
		).pipe(Effect.map((candidate) => ({ candidate, seen })));
	};

	it.effect("makes no further call when the diagram covers the request", () =>
		Effect.gen(function* () {
			const { candidate, seen } = yield* run([complete]);
			expect(seen).toHaveLength(1);
			expect(candidate.text).toBe(complete);
		}),
	);

	it.effect("repairs once with the specific miss and keeps a repair that fixes it", () =>
		Effect.gen(function* () {
			const { candidate, seen } = yield* run([missesTestToShip, complete]);
			expect(seen).toHaveLength(2);
			expect(seen[1]?.prompt.request).toContain('"test → ship');
			expect(candidate.text).toBe(complete);
		}),
	);

	it.effect.each([
		["fixes nothing", missesTestToShip],
		["deletes a step the request names", dropsTest],
		["is not a valid diagram", "not json"],
	] as const)("keeps the original when the repair %s", ([_name, repair]) =>
		Effect.gen(function* () {
			const { candidate, seen } = yield* run([missesTestToShip, repair]);
			expect(seen).toHaveLength(2);
			expect(candidate.text).toBe(missesTestToShip);
		}),
	);

	it.effect("makes no coverage repair when the caller allows none", () =>
		Effect.gen(function* () {
			const { candidate, seen } = yield* run([missesTestToShip], 0);
			expect(seen).toHaveLength(1);
			expect(candidate.text).toBe(missesTestToShip);
		}),
	);
});
