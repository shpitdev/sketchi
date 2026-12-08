import { Result } from "effect";
import { QUADRANT_KEYS, QuadrantValidationError, type QuadrantDiagram } from "../document";
import { type Work } from "./label-search";
import { planLayout, type QuadrantPlan } from "./place-labels";
import { NAME_PAD } from "./place-names";
import {
	CROWDED_LABEL_FONT,
	END_FONT,
	END_LABEL_GAP,
	END_LABEL_WIDTH,
	NAME_FONT,
	widestWord,
	wrapped,
} from "./text-metrics";

/** The plot's side, in pixels; a crowded chart grows through these until its labels read. */
const QUADRANT_PLOT_SIZES = [560, 640, 720, 800, 880, 960] as const;
/** A chart with no more labels than this blocked as it stops growing sets them smaller first. */
const FEW_BLOCKED = 3;
/**
 * The spot checks a chart its first search leaves blocked may spend on the rest, so a chart
 * that can never read fails fast.
 */
const FALLBACK_WORK = 4_000_000;

interface PlotSizeSearch {
	readonly diagram: QuadrantDiagram;
	readonly sizes: readonly number[];
	readonly allowance: number;
	readonly work: Work;
	best: QuadrantPlan | undefined;
	shrunk: QuadrantPlan | undefined;
	next: number;
}

/**
 * The smallest plot every name's longest word fits in a quadrant of, and whose x axis
 * holds its two end labels side by side; none when even the largest plot cannot.
 */
function minimumPlotSize(diagram: QuadrantDiagram): number | undefined {
	const name = Math.max(
		...QUADRANT_KEYS.map((key) => widestWord(diagram.quadrants[key], NAME_FONT)),
	);
	const ends =
		wrapped(diagram.xAxis.low, END_LABEL_WIDTH, END_FONT).width +
		wrapped(diagram.xAxis.high, END_LABEL_WIDTH, END_FONT).width +
		END_LABEL_GAP;
	return QUADRANT_PLOT_SIZES.find((size) => name <= size / 2 - 2 * NAME_PAD && ends <= size);
}

/**
 * The smallest plot whose labels all sit clear, and beside their dots for all but a few;
 * a chart with no such plot is rejected with a repair hint.
 */
export function planQuadrantLayout(
	diagram: QuadrantDiagram,
): Result.Result<QuadrantPlan, QuadrantValidationError> {
	return Result.gen(function* () {
		const minimum = minimumPlotSize(diagram);
		if (minimum === undefined) return yield* Result.fail(wordTooLongError());
		const search: PlotSizeSearch = {
			diagram,
			sizes: QUADRANT_PLOT_SIZES.filter((size) => size >= minimum),
			allowance: Math.max(2, Math.ceil(diagram.points.length * 0.2)),
			work: { spent: 0, limit: Number.POSITIVE_INFINITY },
			best: undefined,
			shrunk: undefined,
			next: 0,
		};
		const grown = growUntilClear(search);
		if (grown) return grown;
		if (!clean(search.best!) && search.best!.blocked + search.best!.covered <= FEW_BLOCKED)
			shrinkLabels(search);
		if (search.best!.blocked || search.best!.covered) {
			const fallback = tryRemainingSizes(search);
			if (fallback) return fallback;
		}
		// A chart that still cannot place every label clear is rejected, never drawn unreadable.
		if (search.best!.blocked || search.best!.covered)
			return yield* Result.fail(tooCrowdedError(search.best!));
		return search.best!;
	});
}

// A plan is worse with more labels blocked, then more leaders over dots, then more leaders.
function score(plan: QuadrantPlan): number[] {
	return [plan.blocked + plan.covered, plan.overDots, plan.leaders];
}

function worse(plan: QuadrantPlan, than: QuadrantPlan): boolean {
	const [a, b] = [score(plan), score(than)];
	const differ = a.findIndex((value, at) => value !== b[at]);
	return differ !== -1 && a[differ]! > b[differ]!;
}

function clean(plan: QuadrantPlan): boolean {
	return plan.blocked + plan.covered + plan.overDots === 0;
}

function done(search: PlotSizeSearch, plan: QuadrantPlan): boolean {
	return clean(plan) && plan.leaders <= search.allowance + plan.clumped;
}

/** One plot size's plan, kept when it reads better than the best so far. */
function attemptSize(search: PlotSizeSearch, size: number): QuadrantPlan {
	const { diagram, work } = search;
	let plan = planLayout(diagram, size, { work });
	// A plot this crowded grows before it retries: names give a blocked label more room
	// and the labels try again, and past that, leaders may pass over other dots.
	const retry = plan.blocked > 0 && plan.blocked <= Math.max(3, diagram.points.length / 4);
	if (retry) {
		const again = planLayout(diagram, size, { crowded: new Set(plan.blockedPoints), work });
		if (!worse(again, plan)) plan = again;
	}
	if (retry && plan.blocked) {
		const again = planLayout(diagram, size, {
			crowded: new Set(plan.blockedPoints),
			relaxed: true,
			work,
		});
		if (!worse(again, plan)) plan = again;
	}
	if (!search.best || worse(search.best, plan)) search.best = plan;
	return plan;
}

// The largest plot sets its labels a size smaller, searches longer, and only then lets
// leaders pass over other dots.
function shrinkLabels(search: PlotSizeSearch): void {
	const { diagram, work } = search;
	const crowded = new Set(search.best!.blockedPoints);
	for (const options of [
		{ labelFont: CROWDED_LABEL_FONT },
		{ labelFont: CROWDED_LABEL_FONT, thorough: true },
		{ labelFont: CROWDED_LABEL_FONT, relaxed: true },
		{ labelFont: CROWDED_LABEL_FONT, relaxed: true, thorough: true },
	]) {
		if ((search.best!.blocked === 0 && options.relaxed) || work.spent > work.limit) break;
		const plan = planLayout(diagram, QUADRANT_PLOT_SIZES.at(-1)!, {
			crowded,
			work,
			...options,
		});
		if (worse(search.best!, plan)) search.best = plan;
		if (clean(search.best!)) break;
	}
	search.shrunk = search.best;
}

// The cheapest search first: a chart grows until its labels sit clear with few leaders,
// and stops growing for fewer leaders once two larger plots in a row read no better, or
// for clear labels once two larger plots in a row block no fewer. With a few labels still
// blocked, the largest plot then sets them smaller.
function growUntilClear(search: PlotSizeSearch): QuadrantPlan | undefined {
	const { sizes } = search;
	let previous: number | undefined;
	let stalled = 0;
	while (search.next < sizes.length) {
		const { best } = search;
		if (best && clean(best) && search.next - sizes.indexOf(best.size) > 2) break;
		const plan = attemptSize(search, sizes[search.next]!);
		search.next += 1;
		if (done(search, plan)) return plan;
		stalled =
			plan.blocked > FEW_BLOCKED && previous !== undefined && plan.blocked >= previous
				? stalled + 1
				: 0;
		previous = plan.blocked;
		if (stalled >= 2) break;
	}
	return undefined;
}

// A chart still blocked tries every size it skipped, then the smaller labels again from
// the best of those, within a fixed budget of spot checks.
function tryRemainingSizes(search: PlotSizeSearch): QuadrantPlan | undefined {
	const { sizes, work } = search;
	work.limit = work.spent + FALLBACK_WORK;
	for (; search.next < sizes.length && work.spent <= work.limit; search.next += 1) {
		const plan = attemptSize(search, sizes[search.next]!);
		if (done(search, plan)) return plan;
	}
	if (search.best !== search.shrunk) shrinkLabels(search);
	return undefined;
}

function wordTooLongError(): QuadrantValidationError {
	return QuadrantValidationError.fromIssues([
		{
			code: "invalid_quadrant_text",
			path: "quadrants",
			message:
				"A quadrant name or the x axis's end labels hold a word too long for the largest plot.",
			hint: "Shorten the longest unbroken word in the quadrant names and the x axis's low and high labels, or break it with a space.",
		},
	]);
}

function tooCrowdedError(best: QuadrantPlan): QuadrantValidationError {
	return QuadrantValidationError.fromIssues([
		{
			code: "quadrant_too_large",
			path: best.blocked ? `points.[${best.blockedPoints[0]}]` : "quadrants",
			message: best.blocked
				? `The labels of ${best.blocked} points cannot all sit clear of the other labels and dots.`
				: "A quadrant name cannot sit clear of every dot in its quadrant.",
			hint: "Spread the scores of points that nearly coincide, shorten their labels or the quadrant names, or split the chart.",
		},
	]);
}
