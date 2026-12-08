import { type ClassDiagram, isClassGeneralization } from "../document/class-schemas";
import { type ClassBox } from "./class-boxes";
import { endLabels, labelWidth } from "./relationship-labels";

/** A class box to place: its size. */
export interface ClassLayoutBox {
	readonly id: string;
	readonly width: number;
	readonly height: number;
	/** Heights of the lines between its compartments, from its top; no port sits on one. */
	readonly dividers?: readonly number[];
}

/**
 * A relationship to place boxes for, drawn from `from` to `to`. A
 * generalization puts `to` (the superclass or interface) in a row above `from`.
 */
export interface ClassLayoutLink {
	readonly id: string;
	readonly from: string;
	readonly to: string;
	readonly generalization: boolean;
	/** A composition or aggregation: `from` is the whole, drawn above or beside its part. */
	readonly whole?: boolean;
	/** Widths of the labels each end carries beside its line; 0 without one. */
	readonly fromLabel: number;
	readonly toLabel: number;
	/** Width of the relationship's own name; 0 without one. */
	readonly label: number;
}

export interface Graph {
	readonly boxes: readonly ClassLayoutBox[];
	readonly index: ReadonlyMap<string, number>;
	readonly links: readonly ClassLayoutLink[];
	/** Generalizations by box index: the superclass above, the subclass below. */
	readonly generalizations: readonly { readonly parent: number; readonly child: number }[];
	/** Every other relationship between two different boxes; `whole` when `a` holds `b`. */
	readonly others: readonly { readonly a: number; readonly b: number; readonly whole: boolean }[];
}

export function graphOf(
	boxes: readonly ClassLayoutBox[],
	links: readonly ClassLayoutLink[],
): Graph {
	const index = new Map(boxes.map((box, at) => [box.id, at]));
	const generalizations: { parent: number; child: number }[] = [];
	const others: { a: number; b: number; whole: boolean }[] = [];
	for (const link of links) {
		const [from, to] = [index.get(link.from)!, index.get(link.to)!];
		if (from === to) continue;
		if (link.generalization) generalizations.push({ parent: to, child: from });
		else others.push({ a: from, b: to, whole: link.whole === true });
	}
	return { boxes, index, links, generalizations, others };
}

export function classLayoutLinks(diagram: ClassDiagram): ClassLayoutLink[] {
	return diagram.relationships.map((relationship) => ({
		id: relationship.id,
		from: relationship.from.trim(),
		to: relationship.to.trim(),
		generalization: isClassGeneralization(relationship.kind),
		whole: relationship.kind === "composition" || relationship.kind === "aggregation",
		fromLabel: Math.max(0, ...endLabels(relationship, "from").map(labelWidth)),
		toLabel: Math.max(0, ...endLabels(relationship, "to").map(labelWidth)),
		label: relationship.label ? labelWidth(relationship.label.trim()) : 0,
	}));
}

export function classLayoutBoxes(
	diagram: ClassDiagram,
	boxes: ReadonlyMap<string, ClassBox>,
): ClassLayoutBox[] {
	return diagram.classes.map((node) => {
		const box = boxes.get(node.id)!;
		return {
			id: node.id,
			width: box.width,
			height: box.height,
			dividers: [box.band, box.band + box.attributesHeight],
		};
	});
}
