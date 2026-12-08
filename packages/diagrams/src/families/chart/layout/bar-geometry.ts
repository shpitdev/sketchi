import { type ChartDiagram, type ChartOrientation } from "../document";
import { measure, type Measured } from "../../measure-text";
import {
	BAR_GAP,
	COLUMN_LABEL_LINES,
	COLUMN_MAX_WIDTH,
	COLUMN_TARGET_WIDTH,
	VALUE_FONT,
} from "./chart-metrics";
import { bandForLabels } from "./text-wrap";
import { formatValue, unitParts, valueDecimals, valueDomain, type UnitParts } from "./value-scale";

interface BarLabel {
	readonly text: Measured;
	readonly value: number;
}

export interface BarPlan {
	readonly diagram: ChartDiagram;
	readonly stacked: boolean;
	readonly parts: UnitParts;
	/** Per category, per series: the authored value and its label. */
	readonly labels: readonly (readonly BarLabel[])[];
	/** Stacked totals per category: positive and negative sums. */
	readonly totals: readonly { readonly up?: BarLabel; readonly down?: BarLabel }[];
	readonly domain: { readonly low: number; readonly high: number };
}

export function barPlan(diagram: ChartDiagram): BarPlan {
	const stacked = diagram.stacked === true && diagram.series.length > 1;
	const parts = unitParts(diagram.unit);
	const decimals = Math.max(
		...diagram.series.flatMap((series) => series.values.map(valueDecimals)),
	);
	const labels = diagram.categories.map((_, category) =>
		diagram.series.map((series) => {
			const value = series.values[category]!;
			return { value, text: measure(formatValue(value, parts), VALUE_FONT) };
		}),
	);
	const totals = diagram.categories.map((_, category) => {
		const values = diagram.series.map((series) => series.values[category]!);
		const up = values.filter((value) => value > 0).reduce((sum, value) => sum + value, 0);
		const down = values.filter((value) => value < 0).reduce((sum, value) => sum + value, 0);
		const label = (value: number) => ({
			value,
			text: measure(formatValue(Number(value.toFixed(decimals)), parts, decimals), VALUE_FONT),
		});
		return {
			...(up > 0 || down === 0 ? { up: label(up) } : {}),
			...(down < 0 ? { down: label(down) } : {}),
		};
	});
	const extents = stacked
		? totals.flatMap((total) => [total.up?.value ?? 0, total.down?.value ?? 0])
		: diagram.series.flatMap((series) => series.values);
	return {
		diagram,
		stacked,
		parts,
		labels,
		totals,
		domain: valueDomain(extents, true),
	};
}

/** Columns unless their category names cannot fit under them. */
export function chartBarOrientation(diagram: ChartDiagram): ChartOrientation {
	if (diagram.orientation) return diagram.orientation;
	const plan = barPlan(diagram);
	const group = columnGroup(plan);
	const band = bandForLabels(diagram.categories, group.band, COLUMN_LABEL_LINES, 161);
	return band > 160 || band * diagram.categories.length > COLUMN_MAX_WIDTH
		? "horizontal"
		: "vertical";
}

export interface ColumnGroup {
	readonly bars: number;
	readonly thickness: number;
	readonly band: number;
}

/** Bar thickness and band for columns, widening bars until every value label fits. */
export function columnGroup(plan: BarPlan): ColumnGroup {
	const bars = plan.stacked ? 1 : plan.diagram.series.length;
	const n = plan.diagram.categories.length;
	const spread = Math.min(96, COLUMN_TARGET_WIDTH / n);
	// Many categories take thinner bars before the chart turns or widens.
	const base =
		bars === 1
			? Math.max(16, Math.min(44, Math.round(spread * 0.6)))
			: Math.max(10, Math.round(Math.min(64, spread * 0.75) / bars));
	const valueWidth = Math.max(
		...(plan.stacked
			? plan.totals.flatMap((total) => [total.up?.text.width ?? 0, total.down?.text.width ?? 0])
			: plan.labels.flat().map((label) => label.text.width)),
	);
	const groupWidth = (thickness: number) => bars * thickness + (bars - 1) * BAR_GAP;
	if (bars === 1)
		return { bars, thickness: base, band: Math.max(groupWidth(base) + 20, spread, valueWidth + 8) };
	const thickness = Math.max(base, valueWidth + 2);
	return { bars, thickness, band: Math.max(groupWidth(thickness) + 16, spread) };
}
