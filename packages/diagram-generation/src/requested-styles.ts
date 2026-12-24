import {
	flowchartNodeDetails,
	type FlowchartDocument,
} from "@sketchi/diagrams/families/flowchart/document/document-schemas";
import { resolveFlowchartReference } from "@sketchi/diagrams/families/flowchart/document/references";
import {
	FLOWCHART_NODE_COLORS,
	type FlowchartNodeColor,
	type FlowchartRequestedShape,
} from "@sketchi/diagrams/families/flowchart/document/diagram-schemas";
import { Result, Schema, Predicate } from "effect";

const DIAGRAM_STYLE_SHAPES = ["rectangle", "diamond", "ellipse", "circle"] as const;

const REQUESTED_SHAPES = new Map<unknown, FlowchartRequestedShape>([
	["rectangle", "rectangle"],
	["diamond", "diamond"],
	["oval", "oval"],
	["ellipse", "oval"],
]);

export function requestedShapeNamed(name: unknown): FlowchartRequestedShape | undefined {
	return REQUESTED_SHAPES.get(name);
}

const HexColor = Schema.String.check(Schema.isPattern(/^#[0-9a-fA-F]{6}$/u));

export const DiagramStyle = Schema.Struct({
	targets: Schema.Array(Schema.String).check(Schema.isMinLength(1)),
	fillColor: Schema.optionalKey(HexColor),
	strokeColor: Schema.optionalKey(HexColor),
	textColor: Schema.optionalKey(HexColor),
	shape: Schema.optionalKey(Schema.Literals(DIAGRAM_STYLE_SHAPES)),
}).annotate({ identifier: "DiagramStyle" });

export interface DiagramStyle extends Schema.Schema.Type<typeof DiagramStyle> {}

const STYLE_WORDS =
	/#[0-9a-f]{6}\b|\b(?:red|green|blue|yellow|orange|purple|violet|pink|gr[ae]y|black|white|teal|cyan|magenta|brown|gold|navy|colou?r(?:ed|s)?|highlight(?:ed)?|(?:diamond|circle|ellipse|oval|rectangle)s?)\b/iu;

export function asksForStyling(request: string): boolean {
	return STYLE_WORDS.test(request);
}

export function generatedStyles(raw: unknown, diagnostics: string[]): DiagramStyle[] {
	if (raw === undefined) return [];
	if (!Array.isArray(raw)) {
		diagnostics.push("style_dropped: styles must be an array; the diagram draws unstyled.");
		return [];
	}
	return raw.flatMap((entry, index) => {
		const normalized = Predicate.isObject(entry)
			? {
					...entry,
					...(typeof entry["shape"] === "string" ? { shape: entry["shape"].toLowerCase() } : {}),
				}
			: entry;
		const decoded = Schema.decodeUnknownResult(DiagramStyle)(normalized);
		if (Result.isSuccess(decoded)) {
			const style = decoded.success;
			if (style.fillColor || style.strokeColor || style.textColor || style.shape) return [style];
		}
		diagnostics.push(
			`style_dropped: styles.${String(index)} needs targets and a #rrggbb color or a ${DIAGRAM_STYLE_SHAPES.join(", ")} shape; it is not applied.`,
		);
		return [];
	});
}

const hexRgb = (hex: string) => [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16));

function paletteColor(hex: string): FlowchartNodeColor {
	const wanted = hex.toLowerCase();
	const entries = Object.entries(FLOWCHART_NODE_COLORS) as [
		FlowchartNodeColor,
		{ readonly stroke: string; readonly fill: string },
	][];
	const exact = entries.find(([, { stroke, fill }]) => stroke === wanted || fill === wanted);
	if (exact) return exact[0];
	const [r, g, b] = hexRgb(wanted);
	const distance = (stroke: string) => {
		const [sr, sg, sb] = hexRgb(stroke);
		return ((r ?? 0) - (sr ?? 0)) ** 2 + ((g ?? 0) - (sg ?? 0)) ** 2 + ((b ?? 0) - (sb ?? 0)) ** 2;
	};
	return entries.reduce((best, entry) =>
		distance(entry[1].stroke) < distance(best[1].stroke) ? entry : best,
	)[0];
}

export function flowchartStylesAsNodeColors(
	document: FlowchartDocument,
	styles: readonly DiagramStyle[],
): { readonly document: FlowchartDocument; readonly styles: DiagramStyle[] } {
	const declared = Object.entries(document.nodes).map(
		([id, node]) => [id, flowchartNodeDetails(node).label] as const,
	);
	const nodes: Record<string, FlowchartDocument["nodes"][string]> = { ...document.nodes };
	const rest: DiagramStyle[] = [];
	for (const style of styles) {
		const color = style.strokeColor ?? style.fillColor;
		const requestedShape = requestedShapeNamed(style.shape);
		const kept: string[] = [];
		for (const target of style.targets) {
			const found = resolveFlowchartReference(target, declared);
			const current = found ? nodes[found.id] : undefined;
			if (!found || current === undefined || (!color && !requestedShape)) {
				kept.push(target);
				continue;
			}
			nodes[found.id] = {
				...flowchartNodeDetails(current),
				...(color ? { color: paletteColor(color) } : {}),
				...(requestedShape ? { requestedShape } : {}),
			};
		}
		const moved = style.targets.filter((target) => !kept.includes(target));
		const leftover = {
			...(style.textColor ? { textColor: style.textColor } : {}),
			...(style.shape && !requestedShape ? { shape: style.shape } : {}),
		};
		if (kept.length > 0) rest.push(DiagramStyle.make({ ...style, targets: kept }));
		if (moved.length > 0 && Object.keys(leftover).length > 0)
			rest.push(DiagramStyle.make({ targets: moved, ...leftover }));
	}
	return { document: { ...document, nodes }, styles: rest };
}
