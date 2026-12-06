import { Schema } from "effect";

/**
 * How a mark meets light and dark surfaces, measured from its pixels drawn on
 * a transparent canvas.
 *
 * - `mono-dark`: neutral (black or gray) ink, mostly darker than mid-tone.
 * - `mono-light`: neutral ink, mostly lighter than mid-tone.
 * - `multicolor`: brand colors, never recolored.
 */
export const IconColorMode = Schema.Literals(["mono-dark", "mono-light", "multicolor"]);
export type IconColorMode = typeof IconColorMode.Type;

/**
 * What keeps a mark visible on a surface it would blend into: `invert` (a
 * neutral mark only, so no brand color changes) or a neutral `plate` behind
 * it (a multicolor mark, whose artwork is never touched).
 */
export const IconSurfaceTreatment = Schema.Literals(["invert", "plate"]);
export type IconSurfaceTreatment = typeof IconSurfaceTreatment.Type;

const colorFields = {
	colorMode: IconColorMode,
	onDark: Schema.optionalKey(IconSurfaceTreatment),
	onLight: Schema.optionalKey(IconSurfaceTreatment),
};

/** A neutral mark is only inverted, a multicolor one only plated. */
const treatmentFitsColorMode = Schema.makeFilter(
	(color: Schema.Struct.Type<typeof colorFields>) => {
		const treatment = color.colorMode === "multicolor" ? "plate" : "invert";
		return [color.onDark, color.onLight].every(
			(surface) => surface === undefined || surface === treatment,
		);
	},
	{ message: "A neutral mark is only inverted and a multicolor mark only plated." },
);

export const IconColor = Schema.Struct(colorFields).check(treatmentFitsColorMode);
export interface IconColor extends Schema.Schema.Type<typeof IconColor> {}

// Field order is the generated JSON's key order, which decoding keeps.
export const SketchiIconViewBox = Schema.Struct({
	minX: Schema.Number,
	minY: Schema.Number,
	width: Schema.Number,
	height: Schema.Number,
});
export interface SketchiIconViewBox extends Schema.Schema.Type<typeof SketchiIconViewBox> {}

export const SketchiIcon = Schema.Struct({
	aliases: Schema.Array(Schema.String),
	bytes: Schema.Number,
	collection: Schema.String,
	colorMode: colorFields.colorMode,
	keywords: Schema.Array(Schema.String),
	name: Schema.String,
	onDark: colorFields.onDark,
	onLight: colorFields.onLight,
	slug: Schema.String,
	svgPath: Schema.String,
	variant: Schema.optionalKey(Schema.String),
	viewBox: SketchiIconViewBox,
}).check(treatmentFitsColorMode);
export interface SketchiIcon extends Schema.Schema.Type<typeof SketchiIcon> {}

export const IconManifest = Schema.Struct({
	generatedAt: Schema.optionalKey(Schema.String),
	icons: Schema.Array(SketchiIcon),
	summary: Schema.Struct({
		collectionCounts: Schema.Record(Schema.String, Schema.Number),
		totalIcons: Schema.Number,
	}),
	version: Schema.Literal(1),
});
export interface IconManifest extends Schema.Schema.Type<typeof IconManifest> {}

/** The generated catalog: the public manifest and each mark's SVG source path. */
export const IconCatalog = Schema.Struct({
	manifest: IconManifest,
	sources: Schema.Record(Schema.String, Schema.String.check(Schema.isStartingWith("/"))),
}).check(
	Schema.makeFilter(({ manifest, sources }) =>
		manifest.icons
			.filter((icon) => !Object.hasOwn(sources, icon.slug))
			.map((icon) => ({ path: ["sources", icon.slug], issue: "Icon has no source path." })),
	),
);
export interface IconCatalog extends Schema.Schema.Type<typeof IconCatalog> {}

export function formatCollectionLabel(collection: string): string {
	if (collection === "gcp") return "Google Cloud";
	if (collection === "gcp-products") return "Google Cloud Products";
	if (collection === "aws") return "AWS";
	if (collection === "aws-resources") return "AWS Resources";
	return collection
		.split("-")
		.map((part) =>
			["ai", "ci", "iot", "paas"].includes(part)
				? part.toUpperCase()
				: part.charAt(0).toUpperCase() + part.slice(1),
		)
		.join(" ");
}
