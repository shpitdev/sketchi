export interface FontFile {
	readonly family: string;
	/** Under the `fonts` directory every surface serves. */
	readonly file: string;
	readonly unicodeRange: string;
}

const hand = (hash: string, unicodeRange: string): FontFile => ({
	family: "Excalifont",
	file: `Excalifont/Excalifont-Regular-${hash}.woff2`,
	unicodeRange,
});

/** Excalidraw 0.18's Excalifont subsets, vendored in this package's `fonts` directory. */
export const EXCALIFONT_FILES: readonly FontFile[] = [
	hand(
		"a88b72a24fb54c9f94e3b5fdaa7481c9",
		"U+20-7e,U+a0-a3,U+a5-a6,U+a8-ab,U+ad-b1,U+b4,U+b6-b8,U+ba-ff,U+131,U+152-153,U+2bc,U+2c6,U+2da,U+2dc,U+304,U+308,U+2013-2014,U+2018-201a,U+201c-201e,U+2020,U+2022,U+2024-2026,U+2030,U+2039-203a,U+20ac,U+2122,U+2212",
	),
	hand(
		"be310b9bcd4f1a43f571c46df7809174",
		"U+100-130,U+132-137,U+139-149,U+14c-151,U+154-17e,U+192,U+1fc-1ff,U+218-21b,U+237,U+1e80-1e85,U+1ef2-1ef3,U+2113",
	),
	hand("b9dcf9d2e50a1eaf42fc664b50a3fd0d", "U+400-45f,U+490-491,U+2116"),
	hand(
		"41b173a47b57366892116a575a43e2b6",
		"U+37e,U+384-38a,U+38c,U+38e-393,U+395-3a1,U+3a3-3a8,U+3aa-3cf,U+3d7",
	),
	hand(
		"3f2c5db56cc93c5a6873b1361d730c16",
		"U+2c7,U+2d8-2d9,U+2db,U+2dd,U+302,U+306-307,U+30a-30c,U+326-328,U+212e,U+2211,U+fb01-fb02",
	),
	hand(
		"349fac6ca4700ffec595a7150a0d1e1d",
		"U+462-463,U+472-475,U+4d8-4d9,U+4e2-4e3,U+4e6-4e9,U+4ee-4ef",
	),
	hand("623ccf21b21ef6b3a0d87738f77eb071", "U+300-301,U+303"),
];

const CASCADIA_FILE: FontFile = {
	family: "Cascadia Code",
	file: "Cascadia/CascadiaCode-Regular.woff2",
	unicodeRange: "U+0-10ffff",
};
const LIBERATION_FILE: FontFile = {
	family: "Liberation Sans",
	file: "Liberation/LiberationSans-Regular.woff2",
	unicodeRange: "U+0-10ffff",
};

/** The one-file fonts, by the font numbers Excalidraw gives them. */
const PLAIN_FILES = [
	{ file: CASCADIA_FILE, fontNumbers: [3] },
	{ file: LIBERATION_FILE, fontNumbers: [2, 9] },
];

export const FONT_FILES: readonly FontFile[] = [
	...EXCALIFONT_FILES,
	...PLAIN_FILES.map(({ file }) => file),
];

const ranges = new Map(
	EXCALIFONT_FILES.map(({ file, unicodeRange }) => [
		file,
		unicodeRange.split(",").map((range) => {
			const [start = "", end = start] = range.slice(2).split("-");
			return [Number.parseInt(start, 16), Number.parseInt(end, 16)] as const;
		}),
	]),
);

const covers = ({ file }: FontFile, glyph: string) => {
	const codePoint = glyph.codePointAt(0) ?? 0;
	return ranges.get(file)?.some(([start, end]) => codePoint >= start && codePoint <= end) ?? false;
};

/** The first glyph the hand-drawn font cannot write. */
export const glyphOutsideExcalifont = (text: string): string | undefined =>
	Array.from(text).find(
		(glyph) => !/[\t\n\r]/u.test(glyph) && !EXCALIFONT_FILES.some((file) => covers(file, glyph)),
	);

interface TextSource {
	readonly [field: string]: unknown;
}

/** The font files a drawing's words and frame names need. */
export function fontFilesFor(elements: readonly TextSource[], title = ""): FontFile[] {
	const written = elements.flatMap((element) => {
		const words = element["type"] === "text" ? element["text"] : element["name"];
		return typeof words === "string" ? [words] : [];
	});
	const glyphs = [...new Set([title, "Frame", ...written].join(""))];
	const usedNumbers = new Set(elements.map(({ fontFamily }) => fontFamily));
	return [
		...EXCALIFONT_FILES.filter((file) => glyphs.some((glyph) => covers(file, glyph))),
		...PLAIN_FILES.filter(({ fontNumbers }) =>
			fontNumbers.some((fontNumber) => usedNumbers.has(fontNumber)),
		).map(({ file }) => file),
	];
}

export const fontFaceRule = ({ family, unicodeRange }: FontFile, base64: string): string =>
	`@font-face{font-family:"${family}";src:url(data:font/woff2;base64,${base64}) format("woff2");unicode-range:${unicodeRange}}`;
