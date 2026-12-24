import "@tanstack/react-start/server-only";
import type { BuildIssue } from "@sketchi/diagrams/build/build-issue";
import { familyForType } from "@sketchi/diagrams/family-registry";
import { Effect, Stream } from "effect";
import { Response } from "effect/ai";
import type { StudioTurnOutcome } from "./studio-build-tool.server";

const ER_TOOL = familyForType("er").docs.toolName;

export const STUDIO_RAN_OUT_REPLY =
	"I ran out of room before I could finish this diagram. Try again, or ask for a smaller diagram.";

/** Any other issue names an id or a path of the call, which the user never sees. */
const concernsWholeDiagram = ({ ref }: BuildIssue) =>
	ref?.kind === "diagram" && ref.path === undefined;

function studioRejectedReply(issues: readonly BuildIssue[]): string {
	const reasons = [
		...new Set(
			issues
				.filter((issue) => issue.severity !== "info" && concernsWholeDiagram(issue))
				.map((issue) => issue.message.trim())
				.filter(Boolean),
		),
	];
	const shown = reasons.slice(0, 3).join(" ");
	return `I couldn't save a diagram for this request.${shown ? ` The last attempt was rejected: ${shown}` : ""}${reasons.length > 3 ? ` (${reasons.length - 3} more issues.)` : ""} Try simplifying or rephrasing the request.`;
}

function textParts(text: string): Response.AnyPart[] {
	// runScopedMessageIds replaces the id.
	const id = "reply";
	return [
		Response.makePart("text-start", { id }),
		Response.makePart("text-delta", { id, delta: text }),
		Response.makePart("text-end", { id }),
	];
}

function editText(
	blocks: readonly Response.AnyPart[],
	edit: (text: string) => string,
): Response.AnyPart[] {
	const texts = new Map<string, string>();
	for (const block of blocks)
		if (block.type === "text-delta") texts.set(block.id, (texts.get(block.id) ?? "") + block.delta);
	return blocks.flatMap((block): readonly Response.AnyPart[] => {
		if (block.type !== "text-delta") return [block];
		const delta = edit(texts.get(block.id) ?? "");
		texts.delete(block.id);
		return delta ? [{ ...block, delta }] : [];
	});
}

const PLANS_ALOUD =
	/\bthe user (?:wants|asks|asked|is asking|says|said|named|gave|specified|requested|described)\b|\b(?:build|edit)_\w+|\b(?:craft|flowchart) rules\b|\b(?:per|by) the rules?\b|\bthe rules? (?:is|are|says?)\b|\bflowchart tool\b|\bsaved (?:flowchart|diagram) (?:is|has)\b|\bspecific enough\b/iu;

/** Planning comes before the line meant for the user, so an opening that plans keeps only its last clean sentence. */
const announcement = (text: string) =>
	PLANS_ALOUD.test(text)
		? (text
				.split(/(?<=[.!?])\s+(?=\p{Lu})|\n+/u)
				.filter((sentence) => sentence.trim() && !PLANS_ALOUD.test(sentence))
				.at(-1) ?? "")
		: text;

/**
 * Anthropic names text and reasoning blocks by their index in one response, so every
 * step and every turn repeats "0". The client keys messages by id across the whole
 * conversation; number them within the run instead.
 */
function runScopedMessageIds<E, R>(runId: string) {
	return (parts: Stream.Stream<Response.AnyPart, E, R>) =>
		Stream.suspend(() => {
			let count = 0;
			const ids = new Map<string, string>();
			return Stream.map(parts, (part): Response.AnyPart => {
				switch (part.type) {
					case "text-start":
					case "reasoning-start": {
						const id = `${runId}-${count++}`;
						ids.set(part.id, id);
						return { ...part, id };
					}
					case "text-delta":
					case "text-end":
					case "reasoning-delta":
					case "reasoning-end":
						return { ...part, id: ids.get(part.id) ?? part.id };
					default:
						return part;
				}
			});
		});
}
export function studioReplyStream<E, R>(options: {
	readonly runId: string;
	readonly run: () => Stream.Stream<Response.AnyPart, E, R>;
	readonly outcome: Effect.Effect<StudioTurnOutcome>;
}): Stream.Stream<Response.AnyPart, E, R> {
	return Stream.suspend(() => {
		let told = false;
		let ranOut = false;
		let called = false;
		const relay = () =>
			Stream.suspend(() => {
				let held: Response.AnyPart[] = [];
				const placed = new Set<string>();
				let text = "";
				let calledTool = false;
				return options.run().pipe(
					Stream.mapEffect((part) =>
						Effect.gen(function* () {
							if (
								part.type === "text-start" ||
								part.type === "text-delta" ||
								part.type === "text-end"
							) {
								if (part.type === "text-delta") text += part.delta;
								held.push(part);
								return [];
							}
							if (part.type === "tool-call") calledTool = true;
							if (part.type === "tool-params-start" || part.type === "tool-call") {
								// Only an ER build rewrites the text before its call.
								const turn = yield* options.outcome;
								if (part.name !== ER_TOOL && !turn.drawn) {
									// Between two builds the model only talks about why it builds again.
									const before = called
										? []
										: editText(held, announcement).filter(
												(block) => !(block.type === "text-start" && placed.has(block.id)),
											);
									held = [];
									called = true;
									return [...before, part];
								}
								// The text stays held until the saved diagram decides it, but a tool card
								// must follow the text written before it. Open that text's message
								// now, empty, so the card attaches below it; its content comes at the
								// step's end, or the message closes empty and the reply follows.
								const starts = held.filter(
									(block): block is Response.TextStartPart =>
										block.type === "text-start" && !placed.has(block.id),
								);
								for (const start of starts) placed.add(start.id);
								return [...starts, part];
							}
							if (part.type !== "finish") return [part];
							ranOut = part.reason === "length" && !calledTool && text.trim() === "";
							const turn = yield* options.outcome;
							const reject = !calledTool && held.length > 0 && turn.attempts > 0 && !turn.saved;
							const incomplete =
								part.reason === "length" && !calledTool && !turn.saved && text.trim() !== "";
							const reply = reject
								? studioRejectedReply(turn.rejected)
								: incomplete
									? STUDIO_RAN_OUT_REPLY
									: turn.drawn?.reply && !calledTool && !ranOut
										? turn.drawn.reply(text)
										: undefined;
							const kept = turn.drawn ? editText(held, turn.drawn.preamble) : held;
							const released = reply
								? [
										...[...placed].map((id) => Response.makePart("text-end", { id })),
										...textParts(reply),
									]
								: kept.filter((block) => !(block.type === "text-start" && placed.has(block.id)));
							told ||= reply !== undefined;
							held = [];
							placed.clear();
							text = "";
							calledTool = false;
							return [...released, part];
						}),
					),
					Stream.flattenIterable,
				);
			});
		return relay().pipe(
			Stream.concat(Stream.suspend(() => (ranOut ? relay() : Stream.empty))),
			Stream.concat(
				Stream.unwrap(
					Effect.map(options.outcome, (turn) => {
						const closing =
							turn.attempts > 0 && !turn.saved && !told
								? studioRejectedReply(turn.rejected)
								: ranOut && !turn.saved
									? STUDIO_RAN_OUT_REPLY
									: told
										? undefined
										: turn.drawn?.reply?.("");
						return closing ? Stream.fromIterable(textParts(closing)) : Stream.empty;
					}),
				),
			),
		);
	}).pipe(runScopedMessageIds(options.runId));
}
