import { type IconRecipe } from "@sketchi/drawing";
import { colorDistance, hexRgb, type MarkColor } from "@sketchi/icon-catalog";
import { rankLookAlikes } from "@sketchi/icon-catalog/look-alikes";
import { sanitizeSvg } from "@sketchi/icon-catalog/svg-input";
import { Clock, Context, Effect, Result } from "effect";
import { Prompt } from "effect/ai";

import type { AuthorTurnOutcome, IconDrawSuccess, IconJudgeVerdict, ModelCall } from "../contract";
import {
	confusedRequestText,
	decodeAuthorReply,
	draftRequestText,
	normalizeRecipe,
	sourceTone,
	repairRequestText,
	REVIEW_REQUEST_TEXT,
} from "./author";
import { IconInputError, IconRecipeError, IconTimeoutError } from "./errors";
import { IconImaging, type IconImageExport, type IconImagePrepare } from "./imaging";
import { type IconDrawInput, type IconSource } from "./input";
import { decodeJudgeReply, JUDGE_LOOK_ALIKES, type JudgeCandidate, judgeLineup } from "./judge";
import { type AccountedModelCall, type IconAuthorModel, IconDrawModels } from "./models";
import {
	ICON_EXPORT_SCALE,
	iconLibrary,
	LARGE_ICON_SIZE,
	NODE_ICON_SIZE,
	previewScene,
	roundSheet,
} from "./scenes";

export class IconCatalogSvgs extends Context.Service<
	IconCatalogSvgs,
	{ readonly load: (slug: string) => Effect.Effect<string | undefined> }
>()("@sketchi/icon-draw/IconCatalogSvgs") {}

const AUTHOR_SOURCE_SIZE = 256;
const LINEUP_LOGO_SIZE = 128;
/** The judge's revision counts as a round. */
export const ICON_DRAW_MAX_ROUNDS = 3;
export const ICON_DRAW_BUDGET_MS = 85_000;
const ROUND_RESERVE_MS = 25_000;
const JUDGE_RESERVE_MS = 15_000;
/** More than the lineup needs, so one that fails to load or draw is replaced by the next. */
const LOOK_ALIKE_CANDIDATES = 8;

export interface IconDrawOptions {
	readonly authorModel: IconAuthorModel;
	readonly maxRounds?: number;
	readonly budgetMs?: number;
	readonly note?: string;
}

export interface IconDrawResult extends Omit<IconDrawSuccess, "ok" | "status"> {
	readonly usageReported: boolean;
}

const PAINT_MATCH_DISTANCE = 120;
const TINT_MAX_LINE_DISTANCE = 24;

function isTint(measured: string, paint: string): boolean {
	const [mr, mg, mb] = hexRgb(measured);
	const [pr, pg, pb] = hexRgb(paint);
	const [dr, dg, db] = [255 - pr, 255 - pg, 255 - pb];
	const length = dr * dr + dg * dg + db * db;
	if (length === 0) return false;
	const t = ((mr - pr) * dr + (mg - pg) * dg + (mb - pb) * db) / length;
	if (t <= 0 || t >= 1) return false;
	return (
		Math.hypot(mr - (pr + t * dr), mg - (pg + t * dg), mb - (pb + t * db)) <= TINT_MAX_LINE_DISTANCE
	);
}

export function sourcePalette(source: IconSource, pixels: readonly MarkColor[]): MarkColor[] {
	if (source.kind === "raster" || source.colors.length === 0) return [...pixels];
	const shares = new Map<string, number>();
	for (const [measured, share] of pixels) {
		const paint = [...source.colors].sort(
			(left, right) => colorDistance(left, measured) - colorDistance(right, measured),
		)[0];
		if (paint && colorDistance(paint, measured) <= PAINT_MATCH_DISTANCE) {
			shares.set(paint, (shares.get(paint) ?? 0) + share);
		} else if (!source.colors.some((color) => isTint(measured, color))) {
			shares.set(measured, (shares.get(measured) ?? 0) + share);
		}
	}
	return [...shares.entries()]
		.map(([color, share]): MarkColor => [color, share])
		.sort((left, right) => right[1] - left[1]);
}

function imageBlock(png: string): Prompt.FilePart {
	return Prompt.filePart({ mediaType: "image/png", data: png });
}

function textBlock(text: string): Prompt.TextPart {
	return Prompt.textPart({ text });
}

interface Rendered {
	readonly recipe: IconRecipe;
	readonly sheet: string;
	readonly png28: string;
	readonly png112: string;
}

function renderExports(recipe: IconRecipe, sourcePng: string): IconImageExport[] {
	return [
		{ id: "sheet", scene: roundSheet(recipe, sourcePng), padding: 12, scale: ICON_EXPORT_SCALE },
		{
			id: "png28",
			scene: previewScene(recipe, NODE_ICON_SIZE),
			padding: 4,
			scale: ICON_EXPORT_SCALE,
		},
		{
			id: "png112",
			scene: previewScene(recipe, LARGE_ICON_SIZE),
			padding: 8,
			scale: ICON_EXPORT_SCALE,
		},
	];
}

export const drawIcon = Effect.fn("iconDraw.draw")(function* (
	input: IconDrawInput,
	options: IconDrawOptions,
) {
	const imaging = yield* IconImaging;
	const models = yield* IconDrawModels;
	const catalog = yield* IconCatalogSvgs;
	const startedAt = yield* Clock.currentTimeMillis;
	const maxRounds = options.maxRounds ?? ICON_DRAW_MAX_ROUNDS;
	const budgetMs = options.budgetMs ?? ICON_DRAW_BUDGET_MS;
	const calls: AccountedModelCall[] = [];
	const deadline = startedAt + budgetMs;
	const timeLeft = Effect.map(Clock.currentTimeMillis, (now) => deadline - now);
	const inTime = <A, E, R>(
		stage: IconTimeoutError["stage"],
		reserveMs: number,
		step: Effect.Effect<A, E, R>,
	) =>
		Effect.gen(function* () {
			const remaining = (yield* timeLeft) - reserveMs;
			const timedOut = IconTimeoutError.make({
				message: `The draw ran out of its ${budgetMs / 1000} s budget during the ${stage}.`,
				stage,
			});
			if (remaining <= 0) return yield* timedOut;
			return yield* step.pipe(
				Effect.timeoutOrElse({ duration: remaining, orElse: () => Effect.fail(timedOut) }),
			);
		});

	const prepared = yield* inTime(
		"source",
		JUDGE_RESERVE_MS,
		imaging.run({
			prepare: [
				{
					id: "source",
					source: input.source,
					size: AUTHOR_SOURCE_SIZE,
					quantize: input.source.kind === "raster",
				},
				{
					id: "lineup:source",
					source: input.source,
					size: LINEUP_LOGO_SIZE,
					quantize: input.source.kind === "raster",
				},
			],
			exports: [],
		}),
	);
	const source = prepared.prepared["source"];
	const lineupSource = prepared.prepared["lineup:source"];
	if (!source || !lineupSource) {
		return yield* IconInputError.make({
			code: "blank_image",
			message: "The logo draws nothing visible on white paper.",
			hint: "Send a logo with dark or colored ink; a white mark needs its background.",
		});
	}
	const palette = sourcePalette(input.source, source.features.palette);
	const paletteHexes = palette.map(([hex]) => hex);
	const tone = sourceTone(palette);
	yield* Effect.annotateCurrentSpan({ "sketchi.icon.palette": paletteHexes.join(" ") });

	const lookAlikes = rankLookAlikes(source.features, {
		name: input.name,
		count: LOOK_ALIKE_CANDIDATES,
	});
	const loaded = yield* inTime(
		"lineup",
		JUDGE_RESERVE_MS,
		Effect.forEach(
			lookAlikes,
			({ slug }) =>
				catalog.load(slug).pipe(
					Effect.map((svg) => {
						const sanitized = svg === undefined ? undefined : sanitizeSvg(svg);
						return sanitized?.ok ? { slug, svg: sanitized.value } : undefined;
					}),
				),
			{ concurrency: LOOK_ALIKE_CANDIDATES },
		),
	);
	const lineupPrepare: IconImagePrepare[] = loaded.flatMap((entry) =>
		entry
			? [
					{
						id: `lineup:${entry.slug}`,
						source: { kind: "svg", svg: entry.svg.svg, colors: entry.svg.colors },
						size: LINEUP_LOGO_SIZE,
						quantize: false,
					} satisfies IconImagePrepare,
				]
			: [],
	);
	const lineupImages: Record<string, string> = { source: lineupSource.png };

	let messages = Prompt.make([
		{
			role: "user",
			content: [
				imageBlock(source.png),
				textBlock(draftRequestText(input.name, palette, options.note)),
			],
		},
	]);
	let rounds = 0;
	let accepted = false;
	let current: Rendered | undefined;
	let lastIssues: readonly string[] = [];
	const turns: AuthorTurnOutcome[] = [];

	const authorTurn = Effect.fnUntraced(function* () {
		const reply = yield* inTime(
			"author",
			JUDGE_RESERVE_MS,
			models.author({ model: options.authorModel, messages }),
		);
		rounds += 1;
		calls.push(reply.call);
		messages = Prompt.concat(messages, reply.content);
		return decodeAuthorReply(reply.text);
	});

	const render = Effect.fnUntraced(function* (recipe: IconRecipe) {
		const result = yield* inTime(
			"render",
			JUDGE_RESERVE_MS,
			imaging.run({
				prepare: lineupPrepare.filter(
					({ id }) => lineupImages[id.slice("lineup:".length)] === undefined,
				),
				exports: renderExports(recipe, source.png),
			}),
		);
		for (const [id, image] of Object.entries(result.prepared)) {
			lineupImages[id.slice("lineup:".length)] = image.png;
		}
		const { sheet, png28, png112 } = result.exported;
		if (!sheet || !png28 || !png112) {
			return yield* IconRecipeError.make({
				issues: [],
				message: "The recipe could not be drawn.",
			});
		}
		return { recipe, sheet, png28, png112 } satisfies Rendered;
	});

	const revise = Effect.fnUntraced(function* () {
		const reply = yield* authorTurn();
		const invalid = (issues: readonly string[]) => {
			lastIssues = issues;
			turns.push({ outcome: "invalid", issues });
			messages = Prompt.concat(
				messages,
				Prompt.make([{ role: "user", content: [textBlock(repairRequestText(issues))] }]),
			);
			return "repair" as const;
		};
		if (!reply) return invalid(['The reply was not the {"accept", "recipe"} JSON.']);
		if (reply.accept && current) {
			turns.push({ outcome: "accepted" });
			return "accepted" as const;
		}
		const normalized = normalizeRecipe(reply.recipe, paletteHexes, tone);
		if (!normalized.recipe) {
			return invalid(reply.recipe === null ? ["A draft needs a recipe."] : normalized.issues);
		}
		turns.push({ outcome: "drawn" });
		return yield* render(normalized.recipe);
	});

	const reviseInTime = revise().pipe(
		Effect.catchTag("IconTimeoutError", (error) =>
			current ? Effect.succeed("timeout" as const) : Effect.fail(error),
		),
	);
	const roomForRound = Effect.map(timeLeft, (left) => left >= ROUND_RESERVE_MS + JUDGE_RESERVE_MS);

	while (rounds < maxRounds) {
		if (rounds > 0 && !(yield* roomForRound)) break;
		const outcome = yield* reviseInTime;
		if (outcome === "timeout") break;
		if (outcome === "accepted") {
			accepted = true;
			break;
		}
		if (outcome === "repair") continue;
		current = outcome;
		if (rounds < maxRounds) {
			messages = Prompt.concat(
				messages,
				Prompt.make([
					{
						role: "user",
						content: [imageBlock(current.sheet), textBlock(REVIEW_REQUEST_TEXT)],
					},
				]),
			);
		}
	}
	if (!current) {
		return yield* IconRecipeError.make({
			issues: lastIssues,
			message: "The author did not produce a recipe that can be drawn.",
		});
	}

	// The judge runs only on a full lineup: with fewer look-alikes a pick would mean less.
	const lineupSlugs = loaded
		.flatMap((entry) => (entry && lineupImages[entry.slug] !== undefined ? [entry.slug] : []))
		.slice(0, JUDGE_LOOK_ALIKES);
	const lineup: JudgeCandidate[] =
		lineupSlugs.length === JUDGE_LOOK_ALIKES ? judgeLineup(input.name, lineupSlugs) : [];
	const lineupNames = lineup.map((candidate) =>
		candidate.kind === "source" ? "source" : candidate.slug,
	);
	const judgeOnce = Effect.fnUntraced(function* (drawing: Rendered) {
		const reply = yield* inTime(
			"judge",
			0,
			models.judge({
				sketch: drawing.png28,
				lineup: lineupNames.map((name) => lineupImages[name] ?? ""),
			}),
		);
		calls.push(reply.call);
		const picked = decodeJudgeReply(reply.text, lineup.length);
		return picked === undefined ? undefined : lineupNames[picked - 1];
	});

	let attempts = lineup.length === 0 ? 0 : 1;
	const first =
		lineup.length === 0
			? Result.fail({
					message: `Only ${lineupSlugs.length} of the ${JUDGE_LOOK_ALIKES} look-alikes the judge needs could be drawn.`,
				})
			: yield* judgeOnce(current).pipe(Effect.result);
	let picked = Result.isSuccess(first) ? first.success : undefined;
	let judgeError = Result.isFailure(first) ? first.failure.message : undefined;
	if (
		Result.isSuccess(first) &&
		picked !== undefined &&
		picked !== "source" &&
		rounds < maxRounds &&
		(yield* roomForRound)
	) {
		const confused = lineupImages[picked];
		if (confused) {
			messages = Prompt.concat(
				messages,
				Prompt.make([
					{
						role: "user",
						content: [
							imageBlock(source.png),
							imageBlock(confused),
							textBlock(confusedRequestText()),
						],
					},
				]),
			);
			const outcome = yield* reviseInTime;
			if (outcome !== "accepted" && outcome !== "repair" && outcome !== "timeout") {
				attempts += 1;
				const second = yield* judgeOnce(outcome).pipe(Effect.result);
				if (Result.isSuccess(second) && second.success === "source") {
					current = outcome;
					picked = "source";
				} else if (Result.isFailure(second)) {
					judgeError = second.failure.message;
				}
			}
		}
	}

	const finishedAt = yield* Clock.currentTimeMillis;
	const judge: IconJudgeVerdict = {
		recognizable: picked === "source",
		...(picked === undefined ? {} : { picked }),
		lineup: lineupNames,
		model: models.judgeModel,
		attempts,
		...(judgeError === undefined ? {} : { error: judgeError }),
	};
	yield* Effect.annotateCurrentSpan({
		"sketchi.icon.rounds": rounds,
		"sketchi.icon.accepted": accepted,
		"sketchi.icon.recognizable": judge.recognizable,
	});
	const sum = (pick: (call: ModelCall) => number) =>
		calls.reduce((total, call) => total + pick(call), 0);
	return {
		name: input.name,
		recipe: current.recipe,
		previews: { png28: current.png28, png112: current.png112 },
		excalidrawlib: iconLibrary(input.name, current.recipe),
		judge,
		palette,
		author: { model: options.authorModel, rounds, accepted, turns },
		usageReported: calls.every((call) => call.usageReported),
		usage: {
			calls: calls.length,
			inputTokens: sum(
				(call) => call.usage.inputTokens + call.usage.cacheReadTokens + call.usage.cacheWriteTokens,
			),
			cacheReadTokens: sum((call) => call.usage.cacheReadTokens),
			cacheWriteTokens: sum((call) => call.usage.cacheWriteTokens),
			outputTokens: sum((call) => call.usage.outputTokens),
			ms: finishedAt - startedAt,
			byCall: calls.map(({ role, model, usage, ms }): ModelCall => ({ role, model, usage, ms })),
		},
	} satisfies IconDrawResult;
});
