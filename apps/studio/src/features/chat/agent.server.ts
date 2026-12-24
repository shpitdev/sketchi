import "@tanstack/react-start/server-only";
import { requestedWorkflow } from "@sketchi/diagrams/families/flowchart/coverage/requested-workflow";
import { normalizeEr } from "@sketchi/diagrams/families/er/document";
import { FlowchartDocumentSchema } from "@sketchi/diagrams/families/flowchart/document/document-schemas";
import { Effect, Schema, Stream } from "effect";
import { AgUi, AgUiSchema, Chat, IdGenerator, LanguageModel, Prompt } from "effect/ai";
import { Sse } from "effect/encoding";
import { HttpServerRequest } from "effect/http";
import { MAX_AGENT_STEPS } from "./agent-limits";
import { MAX_CHAT_MESSAGES, MAX_CHAT_TOTAL_CHARACTERS, messageText } from "./studio-chat-request";
import { MAX_BUILD_LOGOS, StudioModelResult, StudioRequestResult } from "./studio-model-result";
import { StudioAiModel } from "./model.server";
import { erReply } from "./er-reply.server";
import { editSavedErDiagram, savedErDocument } from "./saved-er-edit.server";
import { savedFlowchartDocument } from "./flowchart-edit-tool.server";
import { logosNamedIn, logosWithSlugs } from "../build/icon-catalog.server";
import { readJsonBody } from "../../server/request-body.server";
import { makeStudioFamilyTools } from "./studio-family-tools.server";
import { makeStudioBuildTurn, studioTurnOutcome } from "./studio-build-tool.server";
import { studioReplyStream } from "./studio-reply.server";
import { studioSystemPrompt } from "./studio-system-prompt";

const MAX_CHAT_REQUEST_BYTES = 128 * 1024;
const EventJson = Schema.fromJsonString(AgUiSchema.Event);
const encodeEvent = Schema.encodeEffect(EventJson);
const decodeEvent = Schema.decodeUnknownEffect(EventJson);
const decodeRequestResult = Schema.decodeUnknownEffect(StudioRequestResult);
const encodeModelResult = Schema.encodeEffect(
	Schema.fromJsonString(
		Schema.Struct({
			...StudioModelResult.fields,
			document: Schema.optionalKey(FlowchartDocumentSchema),
		}),
	),
);
const handle = Effect.fn("playground.http.chat")(function* (request: Request) {
	const bounded = yield* readJsonBody(HttpServerRequest.fromWeb(request), MAX_CHAT_REQUEST_BYTES);
	if (bounded._tag === "TooLarge")
		return new Response("Chat request is too large.", { status: 413 });
	if (bounded._tag === "InvalidJson")
		return new Response("Chat request must be valid JSON.", { status: 400 });
	const body = yield* Schema.decodeUnknownEffect(AgUiSchema.RunAgentInput)(bounded.body);
	if (!body.messages.length) return new Response("No messages provided.", { status: 400 });
	if (
		body.messages.length > MAX_CHAT_MESSAGES ||
		// @effect-diagnostics-next-line globalJsonInEffect:off -- The chat cap measures the existing JSON representation of validated messages.
		JSON.stringify(body.messages).length > MAX_CHAT_TOTAL_CHARACTERS
	)
		return new Response("Chat messages exceed the conversation limit.", { status: 413 });
	const model = yield* (yield* StudioAiModel).model;
	const prompt = AgUi.toPrompt(body);
	const earlier = yield* Effect.forEach(
		prompt.content.flatMap((message, index, all) =>
			message.role === "tool"
				? message.content.flatMap((part) =>
						part.type === "tool-result" && !part.isFailure
							? [{ part, turn: all.findLastIndex(({ role }, at) => at < index && role === "user") }]
							: [],
					)
				: [],
		),
		({ part, turn }) =>
			Effect.gen(function* () {
				const { logos, ...result } = yield* decodeRequestResult(part.result);
				return {
					tool: part.name,
					turn,
					result,
					logos: result.ok ? (logos ?? []).slice(0, MAX_BUILD_LOGOS) : [],
				};
			}),
	);
	const savedFlowchart = yield* savedFlowchartDocument(earlier);
	const latestSave = earlier.findLast(({ result }) => result.ok);
	const flowchartSave = earlier.findLast(
		({ result }) => result.ok && result.artifactId === savedFlowchart?.artifactId,
	);
	const modelResults = yield* Effect.forEach(earlier, (build) => {
		const { result } = build;
		return encodeModelResult(
			savedFlowchart && build === flowchartSave
				? { ...result, document: savedFlowchart.document }
				: result,
		);
	});
	// Each decoded result replaces its own part, in order: call ids need not be unique.
	let next = 0;
	const compact = Prompt.make(
		prompt.content.map((message) =>
			message.role === "tool"
				? {
						...message,
						content: message.content.map((part) => {
							if (part.type !== "tool-result" || part.isFailure) return part;
							const text = modelResults[next++];
							return text === undefined
								? part
								: { ...part, modelOutput: [Prompt.makePart("text", { text })] };
						}),
					}
				: message,
		),
	);
	const users = body.messages.filter((message) => message.role === "user");
	const named = logosNamedIn(users.map(messageText).join("\n"));
	const logos = [
		...named,
		...logosWithSlugs(earlier.flatMap((result) => result.logos)).filter(
			(logo) => !named.some((known) => known.slug === logo.slug),
		),
	];
	const userMessages = users.map(messageText);
	const turn = yield* makeStudioBuildTurn(requestedWorkflow(userMessages));
	const savedEr = yield* savedErDocument(earlier);
	const toolkit = yield* makeStudioFamilyTools({
		turn,
		logos,
		request: messageText(users.at(-1)),
		userMessages,
		savedErDiagram: savedEr && normalizeEr(savedEr),
		savedFlowchart: savedFlowchart?.document,
		latestTool: latestSave?.tool,
	});
	const chat = yield* Chat.fromPrompt(Prompt.concat(studioSystemPrompt(logos), compact));
	const edited = yield* editSavedErDiagram(savedEr, userMessages);
	const events = studioReplyStream({
		runId: body.runId,
		run: () =>
			edited
				? Stream.fromIterable(edited.parts)
				: chat.streamText({ prompt: [], toolkit, maxSteps: MAX_AGENT_STEPS, concurrency: 1 }),
		outcome: (edited?.outcome ?? studioTurnOutcome(turn)).pipe(
			Effect.map((outcome) => ({
				...outcome,
				drawn: erReply(outcome, userMessages),
			})),
		),
	}).pipe(
		Stream.provideService(LanguageModel.LanguageModel, model),
		AgUi.fromStreamParts,
		Stream.provideService(IdGenerator.IdGenerator, {
			// @effect-diagnostics-next-line cryptoRandomUUIDInEffect:off -- The agent SDK requests a unique message id through this supplied callback.
			generateId: () => Effect.sync(() => crypto.randomUUID()),
		}),
		// Validate the serialized event before lifecycle sanitization, as AgUiServer.handler does.
		Stream.mapEffect((event) => Effect.flatMap(encodeEvent(event), decodeEvent)),
		AgUi.withRunLifecycle(body),
		Stream.mapEffect((event) =>
			Effect.map(encodeEvent(event), (data) => ({
				_tag: "Event" as const,
				event: "message",
				id: undefined,
				data,
			})),
		),
		Stream.pipeThroughChannel(Sse.encode()),
		Stream.encodeText,
	);
	const context = yield* Effect.context<Stream.Services<typeof events>>();
	return new Response(Stream.toReadableStreamWith(events, context, { signal: request.signal }), {
		headers: { "content-type": "text/event-stream", "cache-control": "no-cache" },
	});
});
export const handleStudioAgentRequest = Effect.fn("playground.http.chat.response")(
	(request: Request) =>
		handle(request).pipe(
			Effect.catchTags({
				SchemaError: () =>
					Effect.succeed(
						new Response("Chat messages are invalid. Reload Studio and try again.", {
							status: 400,
						}),
					),
				StudioAiModelError: () =>
					Effect.succeed(new Response("Chat is temporarily unavailable.", { status: 503 })),
			}),
		),
);
