import { holds, stem, stems } from "../../request-coverage";
import type { FlowchartNode } from "../document/diagram-schemas";

/** A verb negated: "do not send", "never retries". A bare "not ready" or "no reply" is a condition. */
export const NEGATED_ACTION =
	/\b(?:(?:do|does|did|will|would|must|should|can|could|may|might)\s+not|(?:don|doesn|didn|won|wouldn|can|mustn|shouldn)['’]t|cannot|never|avoid|without)\b/iu;

export const ARROW = /\s*(?:→|->|=>|⟶)\s*/u;

/** A clause that states when, not what: the condition before a branch's actions. */
export const CONDITION = /\b(?:if|when|whenever|unless|once|after|before|while|until)\b/iu;
/** Words that name no action of their own: "keeps waiting" acts by waiting. */
export const AUXILIARY = new Set(
	"keep keeps keeping continue continues stay stays remain remains go goes going through still just instead get gets start starts begin begins will can may must should would not no never"
		.split(" ")
		.map(stem),
);

/** The one node an item names, by most of its words, or none when it names none or several. */
export function nodeMatcher(nodes: readonly FlowchartNode[]): (item: string) => number | undefined {
	const nodeStems = nodes.map((node) => new Set(stems(`${node.label} ${node.id}`)));
	return (item) => {
		const wanted = stems(item);
		const scores = nodeStems.map(
			(shown) => wanted.filter((word) => holds(shown, word)).length / wanted.length,
		);
		const best = Math.max(...scores);
		if (!(best >= 0.75)) return undefined;
		const winners = scores.flatMap((score, index) => (score === best ? [index] : []));
		return winners.length === 1 ? winners[0] : undefined;
	};
}
