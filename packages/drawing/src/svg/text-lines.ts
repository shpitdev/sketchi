import { EXCALIFONT_GLYPHS } from "../geometry/excalifont-ink";
import { estimateTextWidth } from "../geometry/text-metrics";
import type { DrawnElement } from "./drawn-element";

interface DrawingFont {
	readonly family: string;
	/** In ems. */
	readonly up: number;
	readonly down: number;
	readonly lineHeight: number;
}

const HAND_FONT: DrawingFont = {
	family: "Excalifont, cursive",
	up: 0.886,
	down: 0.374,
	lineHeight: 1.25,
};

/** The fonts Excalidraw writes, by its font number, with the metrics it places text by. */
const FONTS: Readonly<Record<number, DrawingFont>> = {
	1: { ...HAND_FONT, family: "Virgil, Excalifont, cursive" },
	2: {
		family: "Liberation Sans, Arial, Helvetica, sans-serif",
		up: 1577 / 2048,
		down: 471 / 2048,
		lineHeight: 1.15,
	},
	3: {
		family: "Cascadia Code, ui-monospace, monospace",
		up: 1900 / 2048,
		down: 480 / 2048,
		lineHeight: 1.2,
	},
	5: HAND_FONT,
	6: { family: "Nunito, sans-serif", up: 1.011, down: 0.353, lineHeight: 1.35 },
	7: { family: "Lilita One, sans-serif", up: 0.923, down: 0.22, lineHeight: 1.15 },
	8: { family: "Comic Shanns, monospace", up: 0.75, down: 0.25, lineHeight: 1.25 },
	9: {
		family: "Liberation Sans, Arial, sans-serif",
		up: 1854 / 2048,
		down: 434 / 2048,
		lineHeight: 1.15,
	},
};

const ANCHORS = { center: "middle", left: "start", right: "end" } as const;
const STARTS_RIGHT_TO_LEFT =
	/^\P{L}*[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Thaana}]/u;

export const drawingFont = (fontFamily: number | undefined): DrawingFont =>
	FONTS[fontFamily ?? 5] ?? HAND_FONT;

export interface TextLine {
	readonly attributes: Readonly<Record<string, string>>;
	readonly words: string;
}

export function textLines(element: DrawnElement): TextLine[] {
	const { fontFamily, fontSize = 20, text = "", textAlign = "left", width } = element;
	const { down, family, lineHeight, up } = drawingFont(fontFamily);
	const line = fontSize * (element.lineHeight ?? lineHeight);
	const baseline = (line - fontSize * (up + down)) / 2 + fontSize * up;
	const rightToLeft = STARTS_RIGHT_TO_LEFT.test(text);
	const attributes = {
		fill: element.strokeColor,
		"font-family": family,
		"font-size": `${fontSize}`,
		"text-anchor": rightToLeft && textAlign === "left" ? "end" : ANCHORS[textAlign],
		x: `${{ center: width / 2, left: 0, right: width }[textAlign]}`,
		...(rightToLeft ? { direction: "rtl" } : {}),
	};
	return text
		.replaceAll(/\r\n?/gu, "\n")
		.split("\n")
		.map((words, index) => ({
			attributes: { ...attributes, y: `${index * line + baseline}` },
			words,
		}));
}

/** The inked width, measured where the face's glyphs are known and estimated wide elsewhere. */
export function handTextWidth(text: string, fontSize: number): number {
	const glyphs = Array.from(text);
	const [first, last] = [
		EXCALIFONT_GLYPHS[glyphs[0] ?? ""],
		EXCALIFONT_GLYPHS[glyphs.at(-1) ?? ""],
	];
	const sideGaps = (first?.[1] ?? 0) + (last ? last[0] - last[2] : 0);
	const advances = glyphs.reduce((width, glyph) => {
		const advance = EXCALIFONT_GLYPHS[glyph]?.[0];
		return (
			width +
			(advance === undefined ? estimateTextWidth(glyph, fontSize) : (advance * fontSize) / 1000)
		);
	}, 0);
	return Math.max(0, advances - (sideGaps * fontSize) / 1000);
}
