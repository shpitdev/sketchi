import {
	type CoverageIssue,
	holds,
	keepsLabels,
	keepsLinks,
	linkLabel,
	normalized,
	quoteList,
	stems,
} from "../../request-coverage";
import type { SequenceDiagram, SequenceParticipant } from "./document";

/** What a sequence diagram can miss of the messages its request lists one per line. */
export type SequenceCoverageCode = "sequence_message_missing" | "sequence_order_changed";

const MESSAGE_LINE =
	/^\s*(?:\d+[.)]\s*)?([^\n:>-][^\n:]*?)\s*(-->>|->>|-->|->|=>|→)\s*([^\n:]+?)\s*:\s*(.+?)\s*$/gmu;

function labelMatches(listed: string, drawn: string): boolean {
	const wanted = stems(listed);
	if (wanted.length === 0) return true;
	const shown = new Set(stems(drawn));
	return wanted.filter((word) => holds(shown, word)).length / wanted.length >= 0.5;
}

function sequenceIssues(
	request: string,
	diagram: SequenceDiagram,
): CoverageIssue<SequenceCoverageCode>[] {
	const listed = [...request.matchAll(MESSAGE_LINE)].map((match) => ({
		source: match[1] ?? "",
		target: match[3] ?? "",
		label: match[4] ?? "",
	}));
	if (listed.length < 2) return [];
	const participants = diagram.participants;
	const participantId = (name: string) => {
		const wanted = normalized(name);
		const exact = participants.find(
			(entry) => normalized(entry.label) === wanted || normalized(entry.id) === wanted,
		);
		return exact?.id;
	};
	const messages = diagram.messages;
	const missing: string[] = [];
	const positions: number[] = [];
	for (const entry of listed) {
		const source = participantId(entry.source);
		const target = participantId(entry.target);
		if (source === undefined || target === undefined) continue;
		const index = messages.findIndex(
			(message, position) =>
				!positions.includes(position) &&
				message.source === source &&
				message.target === target &&
				labelMatches(entry.label, message.label),
		);
		if (index === -1) missing.push(`${entry.source} → ${entry.target}: ${entry.label}`);
		else positions.push(index);
	}
	const issues: CoverageIssue<SequenceCoverageCode>[] = [];
	if (missing.length > 0) {
		issues.push({
			code: "sequence_message_missing",
			message: `The request lists ${quoteList(missing)}, but the diagram has no such message between those participants. Draw every listed message.`,
		});
	}
	const inversion = positions.findIndex(
		(position, index) => index > 0 && position < (positions[index - 1] ?? 0),
	);
	if (inversion > 0) {
		issues.push({
			code: "sequence_order_changed",
			message: `The diagram does not keep the request's numbered order of messages: "${messages[positions[inversion] ?? 0]?.label ?? ""}" comes before "${messages[positions[inversion - 1] ?? 0]?.label ?? ""}". Keep the listed order exactly.`,
		});
	}
	return issues;
}

const participantLabel = (participant: SequenceParticipant) => normalized(participant.label);

function messageLinks(diagram: SequenceDiagram): string[] {
	const names = new Map(
		diagram.participants.map((participant) => [participant.id, participantLabel(participant)]),
	);
	return diagram.messages.map((message) => linkLabel(names, message.source, message.target));
}

/** Whether a repair keeps every participant and message. */
function keepsSequenceStructure(
	_request: string,
	original: SequenceDiagram,
	repaired: SequenceDiagram,
): boolean {
	return (
		keepsLabels(original.participants, repaired.participants, participantLabel) &&
		keepsLinks(messageLinks(original), messageLinks(repaired))
	);
}

export const sequenceCoverage = { check: sequenceIssues, keeps: keepsSequenceStructure };
