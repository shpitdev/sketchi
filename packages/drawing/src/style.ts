import { Array as Arr, Effect, Schema, String as Str } from "effect";
export const SKETCHI_DIAGRAM_PALETTE = Object.freeze({
	paper: "#f6f1e7",
	card: "#fffdf8",
	ink: "#1a1712",
	muted: "#4c4639",
	accent: "#8f707f",
});
export const SKETCHI_DIAGRAM_STYLE = Object.freeze({
	accentColor: SKETCHI_DIAGRAM_PALETTE.accent,
	backgroundColor: SKETCHI_DIAGRAM_PALETTE.card,
});
/** A color `share` of the way from the background to `color`. */
export function tint(color: string, background: string, share: number): string {
	const channel = (hex: string, offset: number) =>
		Number.parseInt(Str.slice(offset, offset + 2)(hex), 16);
	const mixed = (offset: number) =>
		Math.round(
			channel(background, offset) + (channel(color, offset) - channel(background, offset)) * share,
		);
	const digits = Arr.map([1, 3, 5], (offset) => Str.padStart(2, "0")(mixed(offset).toString(16)));
	return `#${Arr.join(digits, "")}`;
}
const HexColor = Schema.String.check(Schema.isPattern(/^#[0-9a-fA-F]{6}$/));
export const DiagramStyle = Schema.Struct({
	accentColor: HexColor.pipe(
		Schema.withDecodingDefault(Effect.succeed(SKETCHI_DIAGRAM_STYLE.accentColor)),
	),
	backgroundColor: HexColor.pipe(
		Schema.withDecodingDefault(Effect.succeed(SKETCHI_DIAGRAM_STYLE.backgroundColor)),
	),
}).annotate({ identifier: "DiagramStyle" });
export interface DiagramStyle extends Schema.Schema.Type<typeof DiagramStyle> {}
export const CHART_SERIES_COLORS = [
	"#2a78d6",
	"#eb6834",
	"#1baf7a",
	"#eda100",
	"#e87ba4",
	"#008300",
	"#6250d6",
	"#e34948",
] as const;
