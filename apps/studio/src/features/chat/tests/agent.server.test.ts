import { describe, expect, it, vi } from "@effect/vitest";
import type { CloudflareAiGateway } from "@sketchi/cloudflare/ai-gateway";
import {
	ArtifactStorage,
	makeMemoryArtifactStorage,
	buildFlowchart,
	BuildRuntimeEnvironment,
	buildResponse,
} from "@sketchi/diagrams/build";
import { toCodeModeJsonSchema } from "@sketchi/diagrams/build/json-schema-export";
import { MAX_AGENT_STEPS, MAX_DIAGRAM_BUILD_ATTEMPTS } from "../agent-limits";
import { families, familyForType } from "@sketchi/diagrams/family-registry";
import { type BuildFlowchartResult } from "@sketchi/diagrams/families/flowchart/build";
import { makeTelemetryTestSink, makeWorkersTelemetryLayer } from "@sketchi/observability";
import { Deferred, Duration, Effect, Exit, Layer, Schema, Scope, Stream } from "effect";
import { AgUiSchema, LanguageModel, Response as AiResponse } from "effect/ai";
import { TestClock } from "effect/testing";

import { runStudioEffect } from "../../../server/runtime.server";
import { handleStudioAgentRequest } from "../agent.server";
import { MemoryStudioObjectBucket } from "../../projects/tests/memory-bucket";
import { StudioAiModel, STUDIO_MODEL_IDLE_TIMEOUT } from "../model.server";
import { attemptLimitIssue } from "../studio-build-tool.server";
import { MAX_CHAT_TOTAL_CHARACTERS, studioChatRequestMessages } from "../studio-chat-request";
import { STUDIO_RAN_OUT_REPLY } from "../studio-reply.server";

type GatewayData = Parameters<CloudflareAiGateway["run"]>[0];
const spec = { title: "Review", nodes: { start: "Open", end: "Done" }, edges: [["start", "end"]] };
const event = (value: unknown) => `data: ${JSON.stringify(value)}\n\n`;
const messageStart = {
	type: "message_start",
	message: {
		id: "msg",
		type: "message",
		role: "assistant",
		content: [],
		model: "claude-haiku-5-5",
		stop_reason: null,
		stop_sequence: null,
		usage: { input_tokens: 1, output_tokens: 0 },
	},
};
const terminal = (reason: "end_turn" | "tool_use" | "max_tokens" = "end_turn") => [
	{
		type: "message_delta",
		delta: { stop_reason: reason, stop_sequence: null },
		usage: { output_tokens: reason === "max_tokens" ? 4096 : 1 },
	},
	{ type: "message_stop" },
];
const toolEvents = (args: string, round: number, stopped = true, name = "build_flowchart") => [
	{
		type: "content_block_start",
		index: 0,
		content_block: { type: "tool_use", id: `toolu_${round}`, name, input: {} },
	},
	{
		type: "content_block_delta",
		index: 0,
		delta: { type: "input_json_delta", partial_json: args },
	},
	...(stopped ? [{ type: "content_block_stop", index: 0 }] : []),
];
const toolRound = (args: string, round: number, name?: string) => [
	...toolEvents(args, round, true, name),
	...terminal("tool_use"),
];
const wireResponse = (events: unknown[]) =>
	new Response([messageStart, ...events].map(event).join(""), {
		headers: { "content-type": "text/event-stream" },
	});
it("keeps the gateway settings, all family contracts and compact build results on the real handler/provider path", async () => {
	const calls: GatewayData[] = [];
	const gateway: CloudflareAiGateway = {
		run: async (data, options) => {
			calls.push(data);
			expect(options?.gateway).toEqual({
				collectLog: true,
				skipCache: true,
				metadata: { sketchiSurface: "studio-agent", sketchiTraceId: "trace-wire" },
			});
			return wireResponse(calls.length === 1 ? toolRound(JSON.stringify({ spec }), 1) : terminal());
		},
	};
	const request = new Request("https://studio.test/api/studio/chat", {
		method: "POST",
		headers: { "x-sketchi-trace-id": "trace-wire" },
		body: JSON.stringify({
			threadId: "studio",
			runId: "run-wire",
			messages: [{ id: "u1", role: "user", content: "Draw the release review." }],
		}),
	});
	const response = await runStudioEffect(handleStudioAgentRequest(request), {
		request,
		env: { SKETCHI_ARTIFACTS: new MemoryStudioObjectBucket(), AI: { gateway: () => gateway } },
		platform: { waitUntilPromise: () => undefined },
	});
	const body = await response.text();
	expect(response.status).toBe(200);
	expect(body).not.toContain('"type":"RUN_ERROR"');
	expect(body).toContain('\\"elements\\"');
	expect(calls).toHaveLength(2);
	expect(calls[0]).toMatchObject({
		provider: "anthropic",
		endpoint: "v1/messages",
		headers: { "anthropic-version": "2023-06-01" },
		query: {
			model: "claude-haiku-5-5",
			max_tokens: 4096,
			thinking: { type: "disabled" },
			cache_control: { type: "ephemeral" },
			tool_choice: { type: "auto", disable_parallel_tool_use: true },
			stream: true,
		},
	});
	const first = Schema.decodeUnknownSync(
		Schema.Struct({
			tools: Schema.Unknown,
			system: Schema.Array(Schema.Struct({ cache_control: Schema.Unknown })),
		}),
	)(calls[0]?.query);
	// Haiku 5.5 answers 400 to any temperature.
	expect(calls[0]?.query).not.toHaveProperty("temperature");
	expect(first.system[0]?.cache_control).toEqual({ type: "ephemeral", ttl: "1h" });
	const expected = [...families]
		.sort((a, b) => a.docs.studioOrder - b.docs.studioOrder)
		.map((family) => ({
			name: family.docs.toolName,
			description: family.docs.toolDescription,
			strict: false,
			input_schema: toCodeModeJsonSchema(family.studioInput),
		}));
	expect(first.tools).toMatchObject([...expected, { name: "edit_flowchart" }]);
	const next = JSON.stringify(
		Schema.decodeUnknownSync(Schema.Struct({ messages: Schema.Unknown }))(calls[1]?.query).messages,
	);
	for (const heavy of ['\\"elements\\"', '\\"normalizedSpec\\"', '\\"formats\\"', '\\"inline\\"'])
		expect(next).not.toContain(heavy);
	expect(next).toContain("tool_result");
	expect(next).toContain("artifactId");
});

async function runWire(respond: (round: number) => Response, content = "Draw a flowchart") {
	const calls: GatewayData[] = [];
	const { probe, sink } = makeTelemetryTestSink();
	const storage = makeMemoryArtifactStorage();
	const write = vi.fn(storage.write);
	const request = new Request("https://studio.test/api/studio/chat", {
		method: "POST",
		body: JSON.stringify({
			threadId: "studio",
			runId: "wire",
			messages: [{ id: "user", role: "user", content }],
		}),
	});
	const response = await runStudioEffect(
		handleStudioAgentRequest(request).pipe(
			Effect.provideService(ArtifactStorage, { ...storage, write }),
			Effect.provide(makeWorkersTelemetryLayer({ resource: { serviceName: "studio-test" }, sink })),
		),
		{
			request,
			platform: { waitUntilPromise: () => undefined },
			env: {
				SKETCHI_ARTIFACTS: new MemoryStudioObjectBucket(),
				AI: {
					gateway: () => ({
						run: async (data) => {
							calls.push(data);
							return respond(calls.length);
						},
					}),
				},
			},
		},
	);
	return { body: await response.text(), calls, write, probe };
}

function buildResults<A>(body: string, schema: Schema.Codec<A, unknown>) {
	return body
		.split("\n")
		.filter((line) => line.startsWith("data:"))
		.flatMap((line) => {
			const event = Schema.decodeUnknownSync(Schema.fromJsonString(AgUiSchema.Event))(
				line.slice(5),
			);
			return event.type === "TOOL_CALL_RESULT"
				? [Schema.decodeUnknownSync(Schema.fromJsonString(schema))(event.content)]
				: [];
		});
}

const orgChartShorthand = {
	spec: {
		title: "Engineering",
		employees: [
			{ id: "lead", name: "Engineering Lead" },
			{ id: "dev", name: "Developer", manager: "lead" },
		],
	},
	options: { artifactFormats: ["scene"], inlineArtifacts: ["scene"] },
};

it("shares invalid-input attempts across families and caps later prepared shorthand", async () => {
	const result = await runWire((round) =>
		wireResponse(
			round <= MAX_DIAGRAM_BUILD_ATTEMPTS
				? toolRound(
						'{"spec":{"title":"Missing fields"}}',
						round,
						round === 2 ? "build_sequence_diagram" : "build_flowchart",
					)
				: round === MAX_DIAGRAM_BUILD_ATTEMPTS + 1
					? toolRound(
							JSON.stringify(orgChartShorthand),
							round,
							familyForType("org-chart").docs.toolName,
						)
					: terminal(),
		),
	);
	const results = buildResults(result.body, familyForType("org-chart").contracts.output);
	expect(results).toHaveLength(MAX_DIAGRAM_BUILD_ATTEMPTS + 1);
	expect(results.slice(0, MAX_DIAGRAM_BUILD_ATTEMPTS).map((result) => result.status)).toEqual(
		Array(MAX_DIAGRAM_BUILD_ATTEMPTS).fill("invalid_input"),
	);
	expect(results.at(-1)).toEqual({
		ok: false,
		status: "quality_failed",
		issues: [attemptLimitIssue],
	});
	expect(result.write).not.toHaveBeenCalled();
	expect(result.body).toContain("I couldn't save a diagram");
});

it("draws several diagrams in one turn within the same attempts, and refuses the next one", async () => {
	const titles = ["Happy path", "Failure path", "happy path ", "Refunds", "Returns"];
	const result = await runWire((round) => {
		const title = titles[round - 1];
		return wireResponse(
			title ? toolRound(JSON.stringify({ spec: { ...spec, title } }), round) : terminal(),
		);
	});
	const results = buildResults(result.body, familyForType("flowchart").contracts.output);
	expect(results.map(({ ok }) => ok)).toEqual([true, true, true, true, false]);
	expect(results[2]).toEqual(results[0]);
	expect(new Set(results.map((drawn) => drawn.ok && drawn.artifact.artifactId)).size).toBe(4);
	expect(results.at(-1)?.issues[0]?.message).toContain("not drawn");
});

it("stops asking for a rebuild once the turn has no attempt left", async () => {
	const steps = { "Happy path": "Ship it", "Failure path": "Roll back" };
	const titles = ["Happy path", "Failure path", "Happy path", "Failure path"] as const;
	const result = await runWire((round) => {
		const title = titles[round - 1];
		if (!title) return wireResponse(terminal());
		const nodes = { start: "Start review", step: steps[title] };
		return wireResponse(
			toolRound(JSON.stringify({ spec: { title, nodes, edges: [["start", "step"]] } }), round),
		);
	}, 'Draw two flowcharts: a happy path with a step labeled "Ship it" and a failure path with a step labeled "Roll back".');
	const hints = buildResults(result.body, familyForType("flowchart").contracts.output).map(
		(drawn) => drawn.issues.some(({ hint }) => hint?.includes("once more")),
	);
	expect(hints).toEqual([true, true, false, false]);
});

it("bounds repeated invalid tool arguments by the native Chat step limit", async () => {
	const result = await runWire((round) =>
		wireResponse(toolRound('{"spec":{"title":"Missing nodes"}}', round)),
	);
	expect(result.calls).toHaveLength(MAX_AGENT_STEPS);
	expect(result.body).not.toContain('"type":"RUN_ERROR"');
	expect(result.body.match(/"type":"TOOL_CALL_RESULT"/g)).toHaveLength(MAX_AGENT_STEPS);
	const results = buildResults(result.body, familyForType("flowchart").contracts.output);
	expect(results.filter((result) => result.status === "invalid_input")).toHaveLength(
		MAX_DIAGRAM_BUILD_ATTEMPTS,
	);
	expect(
		results
			.slice(MAX_DIAGRAM_BUILD_ATTEMPTS)
			.every((result) => result.issues[0]?.message === attemptLimitIssue.message),
	).toBe(true);
	expect(result.write).not.toHaveBeenCalled();
});
const partial = '{"spec":{"title":"Review","nodes":{"a":"Open';
it.each([true, false])(
	"retries a truncated output-limit call once (content_block_stop=%s)",
	async (stopped) => {
		const result = await runWire((round) =>
			wireResponse(
				round === 1
					? [...toolEvents(partial, round, stopped), ...terminal("max_tokens")]
					: terminal(),
			),
		);
		expect(result.calls).toHaveLength(2);
		expect(result.body).not.toContain('"type":"RUN_ERROR"');
		expect(result.body).not.toContain('"type":"TOOL_CALL_RESULT"');
		expect(result.body).not.toContain(STUDIO_RAN_OUT_REPLY);
		expect(result.body).toContain('"type":"RUN_FINISHED"');
		expect(JSON.stringify(result.calls[1]?.query)).not.toContain("toolu_1");
	},
);
it("asks the model to resend a finished call whose input is not valid JSON", async () => {
	const result = await runWire((round) =>
		wireResponse(round === 1 ? toolRound(partial, round) : terminal()),
	);
	expect(result.calls).toHaveLength(2);
	expect(result.body).not.toContain('"type":"RUN_ERROR"');
	expect(buildResults(result.body, familyForType("flowchart").contracts.output)).toMatchObject([
		{ ok: false, status: "invalid_input" },
	]);
});
it("draws a finished call that only has a closing bracket too many", async () => {
	const result = await runWire((round) =>
		wireResponse(round === 1 ? toolRound(`${JSON.stringify({ spec })}}`, round) : terminal()),
	);
	expect(buildResults(result.body, familyForType("flowchart").contracts.output)).toMatchObject([
		{ ok: true },
	]);
});
it("explains exhaustion after the second truncated output-limit call", async () => {
	const result = await runWire((round) =>
		wireResponse([...toolEvents(partial, round), ...terminal("max_tokens")]),
	);
	expect(result.calls).toHaveLength(2);
	expect(result.body).toContain(STUDIO_RAN_OUT_REPLY);
	expect(result.body).not.toContain('"type":"RUN_ERROR"');
	expect(result.body).not.toContain('"type":"TOOL_CALL_RESULT"');
});
it.each(["request", "response body", "response body with stalled gateway cleanup"])(
	"cancels the gateway stream through %s while awaiting the terminal reason",
	async (boundary) => {
		const read = Deferred.makeUnsafe<void>();
		const cancelled = Deferred.makeUnsafe<void>();
		const gatewayAborted = Promise.withResolvers<void>();
		const cleanup = Promise.withResolvers<void>();
		const pending: Promise<unknown>[] = [];
		const abort = new AbortController();
		let calls = 0;
		const request = new Request("https://studio.test/api/studio/chat", {
			method: "POST",
			signal: abort.signal,
			body: JSON.stringify({
				threadId: "studio",
				runId: "cancel",
				messages: [{ id: "u", role: "user", content: "Draw a flowchart" }],
			}),
		});
		const response = await runStudioEffect(handleStudioAgentRequest(request), {
			request,
			platform: { waitUntilPromise: (task) => void pending.push(task) },
			env: {
				SKETCHI_ARTIFACTS: new MemoryStudioObjectBucket(),
				AI: {
					gateway: () => ({
						run: async (_data, options) => {
							calls++;
							options?.signal?.addEventListener("abort", () => gatewayAborted.resolve(), {
								once: true,
							});
							const events = [messageStart, ...toolEvents(partial, 1)].map(event);
							return new Response(
								new ReadableStream<Uint8Array>({
									pull(controller) {
										const next = events.shift();
										if (next) controller.enqueue(new TextEncoder().encode(next));
										else {
											Effect.runSync(Deferred.succeed(read, undefined));
											return new Promise<void>(() => {});
										}
									},
									cancel() {
										Effect.runSync(Deferred.succeed(cancelled, undefined));
										if (boundary === "response body with stalled gateway cleanup")
											return cleanup.promise;
									},
								}),
								{ headers: { "content-type": "text/event-stream" } },
							);
						},
					}),
				},
			},
		});
		const reader = response.body?.getReader();
		if (!reader) throw new Error("Expected the chat response stream.");
		const body = (async () => {
			while (!(await reader.read()).done) {
				// Consume the real handler's SSE until the test cancels it.
			}
		})();
		await Effect.runPromise(Deferred.await(read));
		try {
			const stopping = boundary === "request" ? abort.abort() : reader.cancel();
			await Effect.runPromise(Deferred.await(cancelled));
			await body;
			await stopping;
			expect(pending.length).toBeGreaterThan(0);
			await Promise.all(pending);
			expect(calls).toBe(1);
		} finally {
			cleanup.resolve();
		}
		await gatewayAborted.promise;
	},
);

it.each(["response headers", "the next event"])(
	"fails a model turn that stalls before %s, cancels the gateway, and lets each event reset the bound",
	async (stall) => {
		const scope = Effect.runSync(Scope.make());
		const clock = await Effect.runPromise(Layer.buildWithScope(TestClock.layer(), scope));
		const adjust = (duration: Duration.Input) =>
			Effect.runPromise(TestClock.adjust(duration).pipe(Effect.provide(clock)));
		const almost = Duration.subtract(STUDIO_MODEL_IDLE_TIMEOUT, Duration.seconds(1));
		const encoder = new TextEncoder();
		const requested = Deferred.makeUnsafe<void>();
		const cancelled = Deferred.makeUnsafe<void>();
		let push = (_value: unknown) => {};
		let signal: AbortSignal | undefined;
		let calls = 0;
		const request = new Request("https://studio.test/api/studio/chat", {
			method: "POST",
			body: JSON.stringify({
				threadId: "studio",
				runId: "stall",
				messages: [{ id: "u", role: "user", content: "Draw a flowchart" }],
			}),
		});
		const response = await runStudioEffect(
			handleStudioAgentRequest(request).pipe(Effect.provide(clock)),
			{
				request,
				platform: { waitUntilPromise: () => undefined },
				env: {
					SKETCHI_ARTIFACTS: new MemoryStudioObjectBucket(),
					AI: {
						gateway: () => ({
							run: async (_data, options) => {
								calls++;
								signal = options?.signal;
								Effect.runSync(Deferred.succeed(requested, undefined));
								if (stall === "response headers") return new Promise<Response>(() => {});
								return new Response(
									new ReadableStream<Uint8Array>({
										start(controller) {
											push = (value) => controller.enqueue(encoder.encode(event(value)));
										},
										cancel() {
											Effect.runSync(Deferred.succeed(cancelled, undefined));
										},
									}),
									{ headers: { "content-type": "text/event-stream" } },
								);
							},
						}),
					},
				},
			},
		);
		const reader = response.body?.getReader();
		if (!reader) throw new Error("Expected the chat response stream.");
		const decoder = new TextDecoder();
		let body = "";
		let ended = false;
		let changed = () => {};
		const consumed = (async () => {
			for (let next = await reader.read(); !next.done; next = await reader.read()) {
				body += decoder.decode(next.value, { stream: true });
				changed();
			}
			ended = true;
			changed();
		})();
		const until = async (text: string) => {
			while (!body.includes(text)) {
				if (ended) throw new Error(`The stream ended before ${text}:\n${body}`);
				await new Promise<void>((resolve) => (changed = resolve));
			}
		};
		await Effect.runPromise(Deferred.await(requested));
		if (stall === "the next event") {
			const [start, delta] = toolEvents(partial, 1);
			push(messageStart);
			push(start);
			await until('"type":"TOOL_CALL_START"');
			for (const text of ["alpha", "bravo"]) {
				await adjust(almost);
				push({ ...delta, delta: { type: "input_json_delta", partial_json: text } });
				await until(text);
			}
			expect(body).not.toContain('"type":"RUN_ERROR"');
		}
		await adjust(STUDIO_MODEL_IDLE_TIMEOUT);
		await consumed;
		expect(body).toContain('"type":"RUN_ERROR"');
		expect(body).not.toContain('"type":"RUN_FINISHED"');
		expect(signal?.aborted).toBe(true);
		expect(calls).toBe(1);
		if (stall === "the next event") await Effect.runPromise(Deferred.await(cancelled));
		await Effect.runPromise(Scope.close(scope, Exit.void));
	},
);

const runInput = (messages: unknown) => ({ threadId: "studio", runId: "run-1", messages });
const usage = new AiResponse.Usage({ inputTokens: { total: 1 }, outputTokens: { total: 1 } });
const finish = (reason: AiResponse.FinishReason = "stop") =>
	AiResponse.makePart("finish", { reason, usage });
const answer = (text: string) => [
	AiResponse.makePart("text-start", { id: "t" }),
	AiResponse.makePart("text-delta", { id: "t", delta: text }),
	AiResponse.makePart("text-end", { id: "t" }),
	finish(),
];
async function mockModel(rounds: ReadonlyArray<ReadonlyArray<AiResponse.StreamPartEncoded>>) {
	const calls: LanguageModel.ProviderOptions[] = [];
	const model = await Effect.runPromise(
		LanguageModel.make({
			generateText: () => Effect.die("Unexpected generateText"),
			streamText: (options) => {
				calls.push(options);
				return Stream.fromIterable(rounds[calls.length - 1] ?? []);
			},
		}),
	);
	return { model, calls };
}

describe("chat request boundaries", () => {
	const message = {
		id: "user-1",
		role: "user",
		content: "Draw a flowchart",
	};
	function chat(
		body: unknown,
		env: Parameters<typeof runStudioEffect>[1]["env"] = {
			SKETCHI_ARTIFACTS: new MemoryStudioObjectBucket(),
		},
	) {
		const request = new Request("https://studio.test/api/studio/chat", {
			method: "POST",
			body: JSON.stringify({ threadId: "studio", runId: "run-1", ...(body as object) }),
		});
		return runStudioEffect(handleStudioAgentRequest(request), {
			env,
			platform: { waitUntilPromise: () => undefined },
			request,
		});
	}
	it.each([
		{ messages: Array.from({ length: 65 }, () => message) },
		{
			messages: [{ ...message, content: "x".repeat(32_001) }],
		},
		{ messages: [message], extra: "x".repeat(128 * 1024) },
	])("rejects oversized chat input before AI configuration", async (body) => {
		expect((await chat(body)).status).toBe(413);
	});
});

describe("Studio build results the model reads", () => {
	const spec = {
		title: "Release review",
		direction: "TB",
		nodes: { start: "Open release", review: "Approved?", ship: "Ship release", fix: "Fix release" },
		edges: [
			["start", "review"],
			["review", "ship", "yes"],
			["review", "fix", "no"],
			["fix", "review"],
		],
	};
	const build = (input: unknown) =>
		buildResponse(buildFlowchart(input)).pipe(
			Effect.provideService(ArtifactStorage, makeMemoryArtifactStorage()),
			Effect.provideService(BuildRuntimeEnvironment, {
				createId: (prefix) => `${prefix}_fixed`,
			}),
		);

	it("keeps the scene, its files and the normalized spec out of every model call", async () => {
		const earlier: BuildFlowchartResult = await Effect.runPromise(build({ spec }));
		expect(JSON.stringify(earlier)).toContain('"elements"');
		const { model, calls } = await mockModel([
			[
				AiResponse.makePart("tool-call", {
					id: "call-2",
					name: "build_flowchart",
					providerExecuted: false,
					params: { spec: { ...spec, title: "Release review, revised" } },
				}),
				finish("tool-calls"),
			],
			answer("Updated."),
		]);
		const request = new Request("https://studio.test/api/studio/chat", {
			method: "POST",
			body: JSON.stringify(
				runInput(
					studioChatRequestMessages([
						{ id: "u1", role: "user", content: "Draw the release review." },
						{
							id: "a1",
							role: "assistant",
							content: "Here it is.",
							toolCalls: [
								{
									id: "call-1",
									type: "function",
									function: { name: "build_flowchart", arguments: JSON.stringify({ spec }) },
								},
							],
						},
						{ id: "r1", role: "tool", toolCallId: "call-1", content: JSON.stringify(earlier) },
						{ id: "u2", role: "user", content: "Retitle it." },
					]),
				),
			),
		});
		const response = await runStudioEffect(
			handleStudioAgentRequest(request).pipe(
				Effect.provideService(StudioAiModel, { model: Effect.succeed(model) }),
			),
			{
				env: { SKETCHI_ARTIFACTS: new MemoryStudioObjectBucket() },
				platform: { waitUntilPromise: () => undefined },
				request,
			},
		);
		const body = await response.text();
		expect(body).toContain('\\"elements\\"');
		expect(calls).toHaveLength(2);
		const prompts = calls
			.flatMap((call) =>
				call.prompt.content.flatMap((message) =>
					message.role === "tool"
						? message.content.flatMap((part) =>
								part.type === "tool-result" ? part.modelOutput : [],
							)
						: [],
				),
			)
			.map((part) => (part?.type === "text" ? part.text : ""))
			.join("\n");
		for (const kept of ['"elements"', '"files"', '"inline"', "normalizedSpec", '"formats"'])
			expect(prompts).not.toContain(kept);
		expect(prompts).toContain('"artifactId":"artifact_fixed"');
		expect(prompts).toContain('"status":"accepted"');
	});

	it("edits the saved flowchart and leaves everything the edit does not name as it was", async () => {
		const storage = makeMemoryArtifactStorage();
		const saved: BuildFlowchartResult = await Effect.runPromise(
			buildResponse(buildFlowchart({ spec })).pipe(
				Effect.provideService(ArtifactStorage, storage),
				Effect.provideService(BuildRuntimeEnvironment, {
					createId: (prefix) => `${prefix}_saved`,
				}),
			),
		);
		if (!saved.ok) throw new Error("The release review should build.");
		const editCall = (id: string, edits: unknown) => [
			AiResponse.makePart("tool-call", {
				id,
				name: "edit_flowchart",
				providerExecuted: false,
				params: { edits },
			}),
			finish("tool-calls"),
		];
		const { model, calls } = await mockModel([
			editCall("call-2", [{ op: "set", nodes: { deploy: null } }]),
			editCall("call-3", [
				{ op: "insert", node: { test: "Run tests" }, between: ["start", "review"] },
			]),
			editCall("call-4", [{ op: "set", nodes: { test: { color: "green" } } }]),
			editCall("call-5", [{ op: "set", nodes: { test: { color: "red" } } }]),
			answer("Added."),
		]);
		const request = new Request("https://studio.test/api/studio/chat", {
			method: "POST",
			body: JSON.stringify(
				runInput(
					studioChatRequestMessages([
						{ id: "u1", role: "user", content: "Draw the release review." },
						{
							id: "a1",
							role: "assistant",
							toolCalls: [
								{
									id: "call-1",
									type: "function",
									function: { name: "build_flowchart", arguments: JSON.stringify({ spec }) },
								},
							],
						},
						{ id: "r1", role: "tool", toolCallId: "call-1", content: JSON.stringify(saved) },
						{ id: "u2", role: "user", content: "Run the tests before the review." },
					]),
				),
			),
		});
		const response = await runStudioEffect(
			handleStudioAgentRequest(request).pipe(
				Effect.provideService(StudioAiModel, { model: Effect.succeed(model) }),
				Effect.provideService(ArtifactStorage, storage),
			),
			{
				env: { SKETCHI_ARTIFACTS: new MemoryStudioObjectBucket() },
				platform: { waitUntilPromise: () => undefined },
				request,
			},
		);
		const [refused, edited, editedAgain, overLimit] = buildResults(
			await response.text(),
			familyForType("flowchart").contracts.output,
		);
		expect(JSON.stringify(calls[0]?.prompt)).toContain("Fix release");
		expect(refused?.issues[0]?.code).toBe("unknown_edit_target");
		if (!edited?.ok) throw new Error("The corrected edit should be accepted.");
		expect(edited.artifact.artifactId).not.toBe(saved.artifact.artifactId);
		expect(edited.normalizedSpec).toEqual({
			...saved.normalizedSpec,
			nodes: { ...saved.normalizedSpec.nodes, test: "Run tests" },
			edges: [["start", "test"], ["test", "review"], ...saved.normalizedSpec.edges.slice(1)],
		});
		if (!editedAgain?.ok) throw new Error("A second edit in the same turn should be accepted.");
		expect(editedAgain.normalizedSpec).toEqual({
			...edited.normalizedSpec,
			nodes: { ...edited.normalizedSpec.nodes, test: { label: "Run tests", color: "green" } },
		});
		expect(overLimit?.ok).toBe(false);
	});

	it("keeps a long conversation on a large diagram within the request limits", async () => {
		const earlier: BuildFlowchartResult = await Effect.runPromise(build({ spec }));
		if (!earlier.ok) throw new Error("The release review should build.");
		const large = {
			...earlier,
			artifact: {
				...earlier.artifact,
				formats: [{ format: "scene", inline: { elements: "x".repeat(16_000) } }],
			},
		};
		const messages: AgUiSchema.Message[] = [];
		for (let edit = 0; edit < 12; edit += 1) {
			messages.push(
				{
					id: `u${edit}`,
					role: "user",
					content: edit === 0 ? "Draw the release review." : `Edit ${edit}.`,
				},
				{
					id: `a${edit}`,
					role: "assistant",
					content: "Updated.",
					toolCalls: [
						{
							id: `call-${edit}`,
							type: "function",
							function: {
								name: "build_flowchart",
								arguments: JSON.stringify({ spec: { ...spec, title: `Release review ${edit}` } }),
							},
						},
					],
				},
				{
					id: `r${edit}`,
					role: "tool",
					toolCallId: `call-${edit}`,
					content: JSON.stringify(large),
				},
			);
		}
		messages.push({ id: "u-last", role: "user", content: "Retitle it." });
		expect(JSON.stringify(messages).length).toBeGreaterThan(MAX_CHAT_TOTAL_CHARACTERS);

		const { model, calls } = await mockModel([answer("Which title?")]);
		const request = new Request("https://studio.test/api/studio/chat", {
			method: "POST",
			body: JSON.stringify(runInput(studioChatRequestMessages(messages))),
		});
		const response = await runStudioEffect(
			handleStudioAgentRequest(request).pipe(
				Effect.provideService(StudioAiModel, { model: Effect.succeed(model) }),
			),
			{
				env: { SKETCHI_ARTIFACTS: new MemoryStudioObjectBucket() },
				platform: { waitUntilPromise: () => undefined },
				request,
			},
		);
		expect(response.status).toBe(200);
		await response.text();
		const prompt = JSON.stringify(calls[0]?.prompt);
		expect(prompt).toContain("Release review 11");
		expect(prompt).toContain("Retitle it.");
	});
});
