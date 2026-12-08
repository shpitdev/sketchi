import { slug } from "../../../ids";
import { type FlowchartDocument } from "./document-schemas";

// A letter first, so no id reads as an integer key, which object key order would move first.
export const FLOWCHART_ID_PATTERN = /^[A-Za-z][\w-]*$/u;

export function flowchartDocumentId(document: Pick<FlowchartDocument, "id" | "title">): string {
	return document.id ?? (slug(document.title) || "flowchart");
}

export const quoted = (ids: Iterable<string>) => [...ids].map((id) => `"${id}"`).join(", ");

function nearestFlowchartIds(id: string, known: Iterable<string>): string[] {
	const ids = [...known];
	const lower = id.toLowerCase();
	const distance = (left: string, right: string) => {
		const row = Array.from({ length: right.length + 1 }, (_, index) => index);
		for (let i = 1; i <= left.length; i += 1) {
			let previous = row[0] ?? 0;
			row[0] = i;
			for (let j = 1; j <= right.length; j += 1) {
				const current = row[j] ?? 0;
				row[j] = Math.min(
					current + 1,
					(row[j - 1] ?? 0) + 1,
					previous + (left[i - 1] === right[j - 1] ? 0 : 1),
				);
				previous = current;
			}
		}
		return row[right.length] ?? 0;
	};
	const close = ids
		.map((candidate) => ({ candidate, score: distance(lower, candidate.toLowerCase()) }))
		.filter(
			({ candidate, score }) =>
				score <= Math.max(2, Math.floor(id.length / 3)) ||
				candidate.toLowerCase().includes(lower) ||
				lower.includes(candidate.toLowerCase()),
		)
		.sort((left, right) => left.score - right.score)
		.map(({ candidate }) => candidate);
	if (close.length > 0) return close.slice(0, 3);
	return ids.length <= 12 ? ids : [];
}

export function unknownFlowchartIdHint(id: string, known: Iterable<string>, noun: string): string {
	const nearest = nearestFlowchartIds(id, known);
	return nearest.length > 0
		? `Use a declared ${noun} id (${quoted(nearest)}), or declare "${id}".`
		: `Declare "${id}", or use a declared ${noun} id.`;
}
