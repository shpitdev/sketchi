/** Maps the user message that opens a turn to the one that opened the turn it continues from. */
export type ContinuedTurns = ReadonlyMap<string, string>;

interface Turn<Message> {
	readonly id: string;
	readonly messages: readonly Message[];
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
): Turn<Message>[] {
	const path: Turn<Message>[] = [];
	let index = turns.findIndex(({ id }) => id === last);
	while (index >= 0) {
		const turn = turns[index];
		if (!turn) break;
		path.unshift(turn);
		const from = continued.get(turn.id);
		const earlier = from === undefined ? -1 : turns.findIndex(({ id }) => id === from);
		index = earlier >= 0 && earlier < index ? earlier : index - 1;
	}
	return path;
}
