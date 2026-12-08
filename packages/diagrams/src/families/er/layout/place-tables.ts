import { estimateTextWidth } from "@sketchi/drawing";
import {
	type ErLayoutLink,
	type ErPlacement,
	type ErPlacementOptions,
	placeErTables,
} from "./columns";
import { END_RUN } from "./ports";
import { type Link, type PinnedEnd, pinnedEnds } from "./relationship-ends";
import { type Table } from "./table-boxes";

export interface Candidate {
	readonly tables: ReadonlyMap<string, Table>;
	readonly links: readonly Link[];
	readonly placement: ErPlacement;
	readonly option: ErPlacementOptions;
	readonly packed: boolean;
}

export function candidateEnds(candidate: Candidate): PinnedEnd[] {
	return pinnedEnds(candidate.links, candidate.placement);
}

export function placeTables(
	tables: ReadonlyMap<string, Table>,
	links: readonly Link[],
	option: ErPlacementOptions,
	ports: ReadonlyMap<string, number>,
): ErPlacement {
	return placeErTables(
		[...tables.values()].map((table) => ({
			id: table.entity.id,
			width: table.width,
			height: table.height,
		})),
		links.map((link): ErLayoutLink => ({
			id: link.relationship.id,
			parent: link.parent.entity,
			child: link.child.entity,
			parentY: link.parent.y,
			childY: link.child.y,
			...(ports.has(`${link.relationship.id}:parent`)
				? { parentPort: link.parent.y + ports.get(`${link.relationship.id}:parent`)! }
				: {}),
			...(ports.has(`${link.relationship.id}:child`)
				? { childPort: link.child.y + ports.get(`${link.relationship.id}:child`)! }
				: {}),
			labelWidth: link.relationship.label
				? Math.min(160, Math.ceil(estimateTextWidth(link.relationship.label, 13)))
				: 0,
		})),
		END_RUN,
		option,
	);
}
