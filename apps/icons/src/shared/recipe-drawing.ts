// Subpath imports: the package entry point would ship every diagram family to a
// page that only draws icons.
import {
	fnv1a32,
	ICON_RECIPE_GRID,
	ICON_RECIPE_INK,
	ICON_RECIPE_PAPER,
	type IconRecipe,
	type IconRecipePart,
	type IconRecipePoint,
	type IconRecipeText,
} from "@sketchi/drawing";
import {
	pathData,
	roughCurve,
	roughEllipse,
	type RoughFill,
	roughLine,
	type RoughOptions,
	roughPath,
	roughPolygon,
	type RoughShape,
} from "@sketchi/drawing/rough-strokes";

export const RECIPE_PREVIEW_SIZE = 96;

const SCALE = RECIPE_PREVIEW_SIZE / ICON_RECIPE_GRID;
const STROKE_WIDTH = 2.5;
const ARROWHEAD = 3 * SCALE;

export interface RecipePalette {
	readonly ink: string;
	readonly paper: string;
}

interface RecipePreviewPath {
	readonly d: string;
	readonly fill: string;
	readonly stroke: string;
	readonly strokeWidth: number;
}

interface RecipePreviewText {
	readonly kind: "text";
	readonly x: number;
	readonly y: number;
	readonly size: number;
	readonly text: string;
	readonly fill: string;
}

interface RecipePreviewShape {
	readonly kind: "shape";
	readonly paths: readonly RecipePreviewPath[];
}

/** The recipe's parts in recipe order, so a later part paints over an earlier one. */
export interface RecipePreview {
	readonly parts: readonly (RecipePreviewShape | RecipePreviewText)[];
}

function paint(value: string | undefined, palette: RecipePalette, fallback: string): string {
	if (value === undefined) return fallback;
	if (value === ICON_RECIPE_INK) return palette.ink;
	if (value === ICON_RECIPE_PAPER) return palette.paper;
	return value;
}

const at = ([x, y]: IconRecipePoint): [number, number] => [x * SCALE, y * SCALE];

function roundedRect(
	[x, y]: IconRecipePoint,
	[width, height]: IconRecipePoint,
	options: RoughOptions,
	fill: RoughFill,
): RoughShape {
	const r = Math.min(width, height) * 0.25;
	const [right, bottom] = [x + width, y + height];
	return roughPath(
		[x + r, y],
		[
			{ type: "line", to: [right - r, y] },
			{ type: "quadratic", control: [right, y], to: [right, y + r] },
			{ type: "line", to: [right, bottom - r] },
			{ type: "quadratic", control: [right, bottom], to: [right - r, bottom] },
			{ type: "line", to: [x + r, bottom] },
			{ type: "quadratic", control: [x, bottom], to: [x, bottom - r] },
			{ type: "line", to: [x, y + r] },
			{ type: "quadratic", control: [x, y], to: [x + r, y] },
			// This closing line has no length, but its random draws keep the seeded fill the same.
			{ type: "line", to: [x + r, y] },
		],
		options,
		fill,
	);
}

function partShapes(
	part: Exclude<IconRecipePart, IconRecipeText>,
	options: RoughOptions,
	fill: RoughFill,
): RoughShape[] {
	if (part.kind === "rect") {
		const [x, y] = at([part.x, part.y]);
		const [width, height] = at([part.width, part.height]);
		if (part.rounded) return [roundedRect([x, y], [width, height], options, fill)];
		const corners = [
			[x, y],
			[x + width, y],
			[x + width, y + height],
			[x, y + height],
		] as const;
		return [roughPolygon(corners, options, fill)];
	}
	if (part.kind === "ellipse")
		return [
			roughEllipse(
				at([part.cx, part.cy]),
				[part.rx * 2 * SCALE, part.ry * 2 * SCALE],
				options,
				fill,
			),
		];
	const points = part.points.map(at);
	const closed = part.kind === "stroke" && part.closed;
	const line = part.smooth
		? roughCurve(closed ? [...points, points[0]!] : points, options, fill)
		: closed
			? roughPolygon(points, options, fill)
			: roughLine(points, options);
	return part.kind === "arrow" ? [line, ...arrowhead(points, options)] : [line];
}

function arrowhead(points: readonly IconRecipePoint[], options: RoughOptions): RoughShape[] {
	const [endX, endY] = points.at(-1)!;
	const [fromX, fromY] = points.at(-2)!;
	const angle = Math.atan2(endY - fromY, endX - fromX);
	return [Math.PI * 0.8, -Math.PI * 0.8].map((turn) =>
		roughLine(
			[
				[endX, endY],
				[endX + ARROWHEAD * Math.cos(angle + turn), endY + ARROWHEAD * Math.sin(angle + turn)],
			],
			options,
		),
	);
}

/** The same rough strokes for equal input, so a preview never jitters between renders. */
export function recipePreview(recipe: IconRecipe, palette: RecipePalette): RecipePreview {
	const parts = recipe.parts.map((part, index): RecipePreviewShape | RecipePreviewText => {
		if (part.kind === "text") {
			const [x, y] = at([part.cx, part.cy]);
			return {
				kind: "text",
				x,
				y,
				size: part.size * SCALE,
				text: part.text,
				fill: paint(part.color, palette, palette.ink),
			};
		}
		const fill = part.kind === "arrow" ? undefined : part.fill;
		const strokeWidth = STROKE_WIDTH * (part.pen ?? 1);
		const options = {
			bowing: 0.6,
			hatchGap: strokeWidth * 4,
			preserveVertices: true,
			roughness: 0.8,
			seed: fnv1a32(`${index}:${JSON.stringify(part)}`, "seed") % 2_147_483_647 || 1,
			singleStroke: false,
		};
		const shapes = partShapes(part, options, fill === undefined ? "none" : "solid");
		return {
			kind: "shape",
			paths: shapes.flatMap((shape): RecipePreviewPath[] => [
				...(shape.fill
					? [
							{
								d: pathData(shape.fill),
								fill: paint(fill, palette, palette.ink),
								stroke: "none",
								strokeWidth: 0,
							},
						]
					: []),
				...(part.stroke === "none"
					? []
					: [
							{
								d: pathData(shape.outline),
								fill: "none",
								stroke: paint(part.stroke, palette, palette.ink),
								strokeWidth,
							},
						]),
			]),
		};
	});
	return { parts };
}
