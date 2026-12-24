import type { AgUiSchema } from "effect/ai";

/** Maps the user message that opens a turn to the drawing it continues from. */
export type ContinuedTurns = ReadonlyMap<
	string,
	{ readonly turn: string; readonly drawnBy: string }
>;

interface Turn<Message> {
	readonly id: string;
	readonly messages: readonly Message[];
}

interface TurnBefore<Message> extends Turn<Message> {
	/** The call whose drawing the next turn continues from, when the user picked it. */
	readonly drawnBy?: string;
}

export function conversationTurns<Message extends { readonly id: string; readonly role: string }>(
	messages: readonly Message[],
): Turn<Message>[] {
	const turns: { id: string; messages: Message[] }[] = [];
	for (const message of messages) {
		const current = turns.at(-1);
		if (message.role === "user" || !current) turns.push({ id: message.id, messages: [message] });
		else current.messages.push(message);
	}
	return turns;
}

/** The turns that led to one turn, oldest first. A turn asked from an older version skips later ones. */
export function turnsLeadingTo<Message>(
	turns: readonly Turn<Message>[],
	continued: ContinuedTurns,
	last: string | undefined,
): TurnBefore<Message>[] {
	const path: TurnBefore<Message>[] = [];
	let index = turns.findIndex(({ id }) => id === last);
	let drawnBy: string | undefined;
	while (index >= 0) {
		const turn = turns[index];
		if (!turn) break;
		path.unshift(drawnBy === undefined ? turn : { ...turn, drawnBy });
		const from = continued.get(turn.id);
		const earlier = from === undefined ? -1 : turns.findIndex(({ id }) => id === from.turn);
		const jumps = earlier >= 0 && earlier < index;
		drawnBy = jumps ? from?.drawnBy : undefined;
		index = jumps ? earlier : index - 1;
	}
	return path;
}

/**
 * The messages that led to one turn. A drawing the user went back to moves after the others of its
 * turn: the latest one is what a request changes, and the assistant still sees what else it drew.
 */
export function messagesLeadingTo(
	turns: readonly Turn<AgUiSchema.Message>[],
	continued: ContinuedTurns,
	last: string,
): AgUiSchema.Message[] {
	return turnsLeadingTo(turns, continued, last).flatMap(({ drawnBy, messages }) => {
		const calls = (message: AgUiSchema.Message) =>
			message.role === "assistant" ? (message.toolCalls ?? []) : [];
		const drew = messages.find((message) => calls(message).some(({ id }) => id === drawnBy));
		const lastCall = messages.findLast((message) => calls(message).length > 0);
		if (!drew || !lastCall || drew === lastCall) return messages;
		return messages.flatMap((message) =>
			message === drew ? [] : message === lastCall ? [message, drew] : [message],
		);
	});
}
