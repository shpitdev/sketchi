import { estimateTextWidth } from "@sketchi/drawing";

import { type ClassNode, classNodeName } from "../document/class-schemas";
import { classAttributeText, classKeywordLine, classMethodText } from "../document/member-text";

/** The name compartment: one 16 px line for the name, another over it for a keyword. */
export const NAME_FONT_SIZE = 16;
export const NAME_LINE = 22;
const NAME_PADDING = 10;
/** Member rows: one line of 14 px text each, 22 units apart. */
export const MEMBER_FONT_SIZE = 14;
export const MEMBER_ROW = 22;
const COMPARTMENT_PADDING = 6;
/** An empty compartment still shows, as UML draws one. */
const EMPTY_COMPARTMENT = 14;
const CELL_PADDING = 12;
const MIN_BOX_WIDTH = 140;

/** A class box's size and the text of its compartments. */
export interface ClassBox {
	readonly node: ClassNode;
	readonly name: string;
	readonly heading: string;
	readonly width: number;
	readonly height: number;
	readonly band: number;
	readonly attributesHeight: number;
	readonly methodsHeight: number;
	readonly attributes: readonly string[];
	readonly methods: readonly string[];
}

const compartment = (lines: readonly string[]) =>
	lines.length > 0 ? 2 * COMPARTMENT_PADDING + lines.length * MEMBER_ROW : EMPTY_COMPARTMENT;

export function measureClassBox(node: ClassNode): ClassBox {
	const name = classNodeName(node).trim();
	const keyword = classKeywordLine(node);
	const attributes = node.attributes.map(classAttributeText);
	const methods = node.methods.map(classMethodText);
	const widest = Math.max(
		estimateTextWidth(name, NAME_FONT_SIZE),
		keyword ? estimateTextWidth(keyword, NAME_FONT_SIZE) : 0,
		...[...attributes, ...methods].map((line) => estimateTextWidth(line, MEMBER_FONT_SIZE)),
	);
	const band = (keyword ? 2 : 1) * NAME_LINE + 2 * NAME_PADDING;
	const [attributesHeight, methodsHeight] = [compartment(attributes), compartment(methods)];
	return {
		node,
		name,
		heading: keyword ? `${keyword}\n${name}` : name,
		width: Math.max(MIN_BOX_WIDTH, Math.ceil(widest) + 2 * CELL_PADDING),
		height: band + attributesHeight + methodsHeight,
		band,
		attributesHeight,
		methodsHeight,
		attributes,
		methods,
	};
}

interface CompartmentText {
	readonly x: number;
	readonly y: number;
	readonly width: number;
	readonly text: string;
}

export interface PlacedClassBox {
	readonly x: number;
	readonly y: number;
	readonly width: number;
	readonly height: number;
	readonly nameBandHeight: number;
	readonly methodsTop: number;
	readonly methodsHeight: number;
	readonly name: { readonly x: number; readonly y: number; readonly maxWidth: number };
	readonly attributesText: CompartmentText | undefined;
	readonly methodsText: CompartmentText | undefined;
}

export function placeClassBox(
	box: ClassBox,
	at: { readonly x: number; readonly y: number; readonly width: number; readonly height: number },
): PlacedClassBox {
	const [width, height] = [at.width, at.height];
	const methodsTop = at.y + box.band + box.attributesHeight;
	// Converted text is centered on its point; each compartment's starts at its left edge.
	const compartmentText = (rows: readonly string[], top: number): CompartmentText | undefined => {
		if (rows.length === 0) return undefined;
		const rowsHeight = rows.length * MEMBER_ROW;
		const rowsWidth = Math.ceil(
			Math.max(...rows.map((row) => estimateTextWidth(row, MEMBER_FONT_SIZE))),
		);
		return {
			x: at.x + CELL_PADDING + rowsWidth / 2,
			y: top + COMPARTMENT_PADDING + rowsHeight / 2,
			width: rowsWidth,
			text: rows.join("\n"),
		};
	};
	return {
		x: at.x,
		y: at.y,
		width,
		height,
		nameBandHeight: box.band,
		methodsTop,
		methodsHeight: at.y + height - methodsTop,
		name: { x: at.x + width / 2, y: at.y + box.band / 2, maxWidth: width - 2 * CELL_PADDING },
		attributesText: compartmentText(box.attributes, at.y + box.band),
		methodsText: compartmentText(box.methods, methodsTop),
	};
}
