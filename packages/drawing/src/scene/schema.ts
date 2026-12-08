import { Effect, Schema } from "effect";
import { IconRecipeSchema } from "../recipe-schema";

export const CANVAS_SPEC_VERSION = 1 as const;

/**
 * maxExportedElements is the most a CLI share link pulls back. A labelled node or
 * connector exports as two Excalidraw elements and a composed shape as several,
 * so maxElements leaves room for a canvas of simple ones. A 5,000-element canvas
 * validates and converts in under a second in Node, and its Browser Run PNG
 * export takes about 14 of its 30 seconds. 4 MB leaves 800 bytes of serialized
 * input per element.
 */
export const CANVAS_LIMITS = Object.freeze({
	maxDimension: 16_384,
	maxElements: 5_000,
	maxExportedElements: 10_000,
	maxGroupsPerElement: 16,
	maxLayouts: 128,
	maxLayers: 64,
	maxPointsPerElement: 256,
	maxSerializedBytes: 4_000_000,
	maxTextLength: 4_096,
	maxZOrderEntries: 5_000,
});

/** Mirrors Excalidraw's bound-text rules, so editing a label in Excalidraw never moves it over the logo. */
export const CANVAS_NODE_ICON = Object.freeze({
	/** Excalidraw's BOUND_TEXT_PADDING. */
	boundTextPadding: 5,
	gap: 4,
	maxAssetBytes: 64 * 1024,
	maxSize: 64,
	maxTotalAssetBytes: 768 * 1024,
	minSize: 16,
});

export const CANVAS_ICON_ELEMENT = Object.freeze({
	maxSize: 512,
	minSize: 16,
});

const NonEmptyString = Schema.String.check(Schema.isMinLength(1));
const FiniteNumber = Schema.Finite;
const PositiveNumber = Schema.Finite.check(Schema.isGreaterThan(0));
const HexColor = Schema.String.check(Schema.isPattern(/^#[0-9a-fA-F]{6}$/u));
const IconSlugInput = NonEmptyString.check(Schema.isMaxLength(128));

export type CanvasStrokeStyle = NonNullable<CanvasStrokeStyleFields["strokeStyle"]>;
export type CanvasFillStyle = NonNullable<CanvasStrokeStyleFields["fillStyle"]>;
export const CANVAS_ARROWHEADS = [
	"arrow",
	"bar",
	"circle",
	"diamond",
	"triangle",
	"crowfoot_one",
	"crowfoot_many",
	"crowfoot_one_or_many",
	"triangle_outline",
	"diamond_outline",
] as const;
export const CanvasArrowhead = Schema.NullOr(Schema.Literals(CANVAS_ARROWHEADS));
export type CanvasArrowhead = typeof CanvasArrowhead.Type;
export type CanvasShapeKind = CanvasShapeElement["shape"];

export const CANVAS_COMPOSED_SHAPES = ["cylinder", "pipe", "document", "bucket"] as const;
export type CanvasComposedShapeKind = (typeof CANVAS_COMPOSED_SHAPES)[number];

export const CanvasPoint = Schema.Struct({
	x: FiniteNumber.pipe(Schema.mutableKey),
	y: FiniteNumber.pipe(Schema.mutableKey),
}).annotate({ identifier: undefined });

export interface CanvasPoint extends Schema.Schema.Type<typeof CanvasPoint> {}

export const CanvasElementComposition = Schema.Struct({
	frameId: Schema.optionalKey(NonEmptyString).pipe(Schema.mutableKey),
	groupIds: Schema.optionalKey(
		Schema.Array(NonEmptyString)
			.pipe(Schema.mutable)
			.annotate({ maxItems: CANVAS_LIMITS.maxGroupsPerElement }),
	).pipe(Schema.mutableKey),
	layerId: Schema.optionalKey(NonEmptyString).pipe(Schema.mutableKey),
	locked: Schema.optionalKey(Schema.Boolean).pipe(Schema.mutableKey),
	opacity: Schema.optionalKey(
		Schema.Number.check(Schema.isFinite(), Schema.isBetween({ minimum: 0, maximum: 100 })),
	).pipe(Schema.mutableKey),
	zIndex: Schema.optionalKey(Schema.Int).pipe(Schema.mutableKey),
});
export interface CanvasElementComposition extends Schema.Schema.Type<
	typeof CanvasElementComposition
> {}

export const CanvasStrokeStyleFields = Schema.Struct({
	fillColor: Schema.optionalKey(HexColor).pipe(Schema.mutableKey),
	fillStyle: Schema.optionalKey(Schema.Literals(["cross-hatch", "hachure", "solid"])).pipe(
		Schema.mutableKey,
	),
	roughness: Schema.optionalKey(Schema.Literals([0, 1, 2])).pipe(Schema.mutableKey),
	strokeColor: Schema.optionalKey(HexColor).pipe(Schema.mutableKey),
	strokeStyle: Schema.optionalKey(Schema.Literals(["dashed", "dotted", "solid"])).pipe(
		Schema.mutableKey,
	),
	strokeWidth: Schema.optionalKey(Schema.Literals([1, 2, 4])).pipe(Schema.mutableKey),
});
export interface CanvasStrokeStyleFields extends Schema.Schema.Type<
	typeof CanvasStrokeStyleFields
> {}

export const CanvasNodeIcon = Schema.Struct({
	slug: IconSlugInput.pipe(Schema.mutableKey),
	size: Schema.Number.check(
		Schema.isFinite(),
		Schema.isBetween(
			{
				minimum: CANVAS_NODE_ICON.minSize,
				maximum: CANVAS_NODE_ICON.maxSize,
			},
			{
				message: `Expected a number between ${CANVAS_NODE_ICON.minSize} and ${CANVAS_NODE_ICON.maxSize}`,
			},
		),
	).pipe(Schema.mutableKey),
	exact: Schema.optionalKey(Schema.Boolean).pipe(Schema.mutableKey),
}).annotate({ identifier: undefined });

export interface CanvasNodeIcon extends Schema.Schema.Type<typeof CanvasNodeIcon> {}

export const CanvasIconAsset = Schema.Struct({
	name: Schema.String,
	recipe: Schema.optionalKey(IconRecipeSchema),
	svg: Schema.optionalKey(Schema.String),
}).annotate({ identifier: undefined });

export interface CanvasIconAsset extends Schema.Schema.Type<typeof CanvasIconAsset> {}

export function canvasIconForm(
	icon: Pick<CanvasNodeIcon, "exact">,
	asset: CanvasIconAsset | undefined,
): "recipe" | "svg" | undefined {
	const forms = icon.exact ? (["svg", "recipe"] as const) : (["recipe", "svg"] as const);
	return forms.find((form) => asset?.[form] !== undefined);
}

export const CANVAS_RENDERER_ROLES = [
	"zone",
	"sequence-lifeline",
	"sequence-activation",
	"timeline-marker",
	"chart-mark",
	"state-marker",
	"gantt-mark",
	"er-table",
	"er-optional",
	"class-box",
	"swimlane",
	"swimlane-header",
	"venn-set",
	"journey-mark",
	"sankey-mark",
	"wireframe-widget",
	"wireframe-region",
	"quadrant-mark",
] as const;
export type CanvasRendererRole = (typeof CANVAS_RENDERER_ROLES)[number];

/**
 * A state marker or Gantt mark is an end of its own connectors and an obstacle
 * to every other, as are a table and a lane's header; keep them out.
 */
export const CANVAS_CROSSABLE_RENDERER_ROLES: readonly CanvasRendererRole[] = [
	"sequence-lifeline",
	"sequence-activation",
	"timeline-marker",
	"chart-mark",
	"er-optional",
	"swimlane",
	"zone",
];

/**
 * Square so bars end exactly at their values and dates, name bands fill their
 * box's top, and neighboring lanes, zones and tints share one boundary.
 */
const SQUARE_CORNER_ROLES: ReadonlySet<CanvasRendererRole> = new Set([
	"chart-mark",
	"sankey-mark",
	"gantt-mark",
	"er-table",
	"class-box",
	"swimlane",
	"swimlane-header",
	"zone",
	"wireframe-region",
	"quadrant-mark",
]);

export function canvasRoundsCorners(
	shape: Pick<CanvasShapeElement, "rendererRole" | "shape">,
): boolean {
	return (
		shape.shape === "rectangle" &&
		(shape.rendererRole === undefined || !SQUARE_CORNER_ROLES.has(shape.rendererRole))
	);
}

/** Excalidraw's DEFAULT_ADAPTIVE_RADIUS. */
const CANVAS_CORNER_RADIUS = 32;
export const CANVAS_WIREFRAME_CORNER_RADIUS = 8;

export function canvasCornerRadius(
	shape: Pick<CanvasShapeElement, "height" | "rendererRole" | "shape" | "width">,
): number {
	return canvasRoundsCorners(shape)
		? Math.min(
				Math.min(shape.width, shape.height) / 4,
				shape.rendererRole === "wireframe-widget"
					? CANVAS_WIREFRAME_CORNER_RADIUS
					: CANVAS_CORNER_RADIUS,
			)
		: 0;
}

export const CanvasShapeElement = Schema.Struct({
	...CanvasElementComposition.fields,
	...CanvasStrokeStyleFields.fields,
	type: Schema.Literal("node"),
	id: NonEmptyString,
	nodeId: NonEmptyString,
	kind: Schema.optionalKey(NonEmptyString),
	icon: Schema.optionalKey(CanvasNodeIcon).pipe(Schema.mutableKey),
	rendererRole: Schema.optionalKey(Schema.Literals(CANVAS_RENDERER_ROLES)),
	shape: Schema.Literals([
		"rectangle",
		"ellipse",
		"diamond",
		"circle",
		"polygon",
		...CANVAS_COMPOSED_SHAPES,
	]).pipe(Schema.mutableKey),
	points: Schema.optionalKey(
		Schema.TupleWithRest(Schema.Tuple([CanvasPoint, CanvasPoint, CanvasPoint]), [CanvasPoint])
			.pipe(Schema.mutable)
			.check(Schema.isMaxLength(CANVAS_LIMITS.maxPointsPerElement)),
	).pipe(Schema.mutableKey),
	textColor: Schema.optionalKey(HexColor).pipe(Schema.mutableKey),
	x: FiniteNumber.pipe(Schema.mutableKey),
	y: FiniteNumber.pipe(Schema.mutableKey),
	width: PositiveNumber.pipe(Schema.mutableKey),
	height: PositiveNumber.pipe(Schema.mutableKey),
	label: NonEmptyString.pipe(Schema.mutableKey),
}).annotate({ identifier: undefined });

export interface CanvasShapeElement extends Schema.Schema.Type<typeof CanvasShapeElement> {}

export const CanvasTextElement = Schema.Struct({
	...CanvasElementComposition.fields,
	type: Schema.Literal("text"),
	id: NonEmptyString,
	containerId: Schema.optionalKey(NonEmptyString),
	textColor: Schema.optionalKey(HexColor).pipe(Schema.mutableKey),
	x: FiniteNumber.pipe(Schema.mutableKey),
	y: FiniteNumber.pipe(Schema.mutableKey),
	text: NonEmptyString.pipe(Schema.mutableKey),
	fontSize: PositiveNumber,
	fontFamily: Schema.optionalKey(Schema.Literals(["hand", "mono", "sans"])),
	lineHeight: Schema.optionalKey(PositiveNumber),
	maxWidth: Schema.optionalKey(PositiveNumber),
	textAlign: Schema.optionalKey(Schema.Literals(["center", "left", "right"])),
	verticalAlign: Schema.optionalKey(Schema.Literals(["bottom", "middle", "top"])),
}).annotate({ identifier: undefined });

export interface CanvasTextElement extends Schema.Schema.Type<typeof CanvasTextElement> {}

export const CanvasConnectorElement = Schema.Struct({
	...CanvasElementComposition.fields,
	...CanvasStrokeStyleFields.fields,
	type: Schema.Literal("arrow"),
	id: NonEmptyString,
	edgeId: NonEmptyString,
	sourceNodeId: NonEmptyString,
	targetNodeId: NonEmptyString.pipe(Schema.mutableKey),
	startArrowhead: Schema.optionalKey(CanvasArrowhead).pipe(Schema.mutableKey),
	endArrowhead: Schema.optionalKey(CanvasArrowhead).pipe(Schema.mutableKey),
	textColor: Schema.optionalKey(HexColor).pipe(Schema.mutableKey),
	points: Schema.NonEmptyArray(CanvasPoint)
		.pipe(Schema.mutable)
		.check(Schema.isMinLength(2), Schema.isMaxLength(CANVAS_LIMITS.maxPointsPerElement))
		.pipe(Schema.mutableKey),
	curved: Schema.optionalKey(Schema.Boolean).pipe(Schema.mutableKey),
	label: Schema.optionalKey(NonEmptyString).pipe(Schema.mutableKey),
}).annotate({ identifier: undefined });

export interface CanvasConnectorElement extends Schema.Schema.Type<typeof CanvasConnectorElement> {}

export const CanvasLineBinding = Schema.Struct({
	elementId: NonEmptyString,
}).annotate({ identifier: undefined });

export interface CanvasLineBinding extends Schema.Schema.Type<typeof CanvasLineBinding> {}

export const CanvasLineElement = Schema.Struct({
	...CanvasElementComposition.fields,
	...CanvasStrokeStyleFields.fields,
	type: Schema.Literal("line"),
	id: NonEmptyString,
	points: Schema.TupleWithRest(Schema.Tuple([CanvasPoint, CanvasPoint]), [CanvasPoint])
		.pipe(Schema.mutable)
		.check(Schema.isMaxLength(CANVAS_LIMITS.maxPointsPerElement))
		.pipe(Schema.mutableKey),
	startBinding: Schema.optionalKey(CanvasLineBinding).pipe(Schema.mutableKey),
	endBinding: Schema.optionalKey(CanvasLineBinding).pipe(Schema.mutableKey),
	startArrowhead: Schema.optionalKey(CanvasArrowhead).pipe(Schema.mutableKey),
	endArrowhead: Schema.optionalKey(CanvasArrowhead).pipe(Schema.mutableKey),
	label: Schema.optionalKey(NonEmptyString).pipe(Schema.mutableKey),
	textColor: Schema.optionalKey(HexColor).pipe(Schema.mutableKey),
}).annotate({ identifier: undefined });

export interface CanvasLineElement extends Schema.Schema.Type<typeof CanvasLineElement> {}

export const CanvasFrameElement = Schema.Struct({
	...CanvasElementComposition.fields,
	...CanvasStrokeStyleFields.fields,
	type: Schema.Literal("frame"),
	id: NonEmptyString,
	nodeId: Schema.optionalKey(NonEmptyString),
	name: Schema.optionalKey(NonEmptyString).pipe(Schema.mutableKey),
	icon: Schema.optionalKey(CanvasNodeIcon).pipe(Schema.mutableKey),
	x: FiniteNumber.pipe(Schema.mutableKey),
	y: FiniteNumber.pipe(Schema.mutableKey),
	width: PositiveNumber.pipe(Schema.mutableKey),
	height: PositiveNumber.pipe(Schema.mutableKey),
}).annotate({ identifier: undefined });

export interface CanvasFrameElement extends Schema.Schema.Type<typeof CanvasFrameElement> {}

export const CanvasIconElement = Schema.Struct({
	...CanvasElementComposition.fields,
	type: Schema.Literal("icon"),
	id: NonEmptyString,
	slug: IconSlugInput.pipe(Schema.mutableKey),
	exact: Schema.optionalKey(Schema.Boolean).pipe(Schema.mutableKey),
	x: FiniteNumber.pipe(Schema.mutableKey),
	y: FiniteNumber.pipe(Schema.mutableKey),
	width: PositiveNumber.pipe(Schema.mutableKey),
	height: PositiveNumber.pipe(Schema.mutableKey),
}).annotate({ identifier: undefined });

export interface CanvasIconElement extends Schema.Schema.Type<typeof CanvasIconElement> {}

export const CanvasElement = Schema.Union(
	[
		CanvasShapeElement,
		CanvasTextElement,
		CanvasConnectorElement,
		CanvasLineElement,
		CanvasFrameElement,
		CanvasIconElement,
	],
	{ mode: "oneOf" },
);
export type CanvasElement = typeof CanvasElement.Type;

export const CanvasLayer = Schema.Struct({
	id: NonEmptyString,
	name: Schema.optionalKey(NonEmptyString),
	locked: Schema.optionalKey(Schema.Boolean),
	visible: Schema.optionalKey(Schema.Boolean),
}).annotate({ identifier: undefined });

export interface CanvasLayer extends Schema.Schema.Type<typeof CanvasLayer> {}

const CanvasLayoutIds = Schema.Array(NonEmptyString)
	.pipe(Schema.mutable)
	.check(Schema.isMinLength(1));

export const CanvasFlowLayout = Schema.Struct({
	type: Schema.Literals(["row", "column", "stack"]),
	ids: CanvasLayoutIds,
	x: Schema.optionalKey(FiniteNumber),
	y: Schema.optionalKey(FiniteNumber),
	gap: Schema.optionalKey(FiniteNumber),
}).annotate({ identifier: undefined });

export interface CanvasFlowLayout extends Schema.Schema.Type<typeof CanvasFlowLayout> {}

export const CanvasGridLayout = Schema.Struct({
	type: Schema.Literal("grid"),
	ids: CanvasLayoutIds,
	columns: Schema.Int.check(
		Schema.isGreaterThanOrEqualTo(1, {
			message: "Too small: expected number to be >=1",
		}),
	),
	x: Schema.optionalKey(FiniteNumber),
	y: Schema.optionalKey(FiniteNumber),
	columnGap: Schema.optionalKey(FiniteNumber),
	rowGap: Schema.optionalKey(FiniteNumber),
}).annotate({ identifier: undefined });

export interface CanvasGridLayout extends Schema.Schema.Type<typeof CanvasGridLayout> {}

export const CanvasAlignLayout = Schema.Struct({
	type: Schema.Literal("align"),
	ids: CanvasLayoutIds,
	axis: Schema.Literals(["x", "y"]),
	alignment: Schema.Literals(["center", "end", "start"]),
}).annotate({ identifier: undefined });

export interface CanvasAlignLayout extends Schema.Schema.Type<typeof CanvasAlignLayout> {}

export const CanvasDistributeLayout = Schema.Struct({
	type: Schema.Literal("distribute"),
	ids: CanvasLayoutIds,
	axis: Schema.Literals(["x", "y"]),
	gap: Schema.optionalKey(FiniteNumber),
}).annotate({ identifier: undefined });

export interface CanvasDistributeLayout extends Schema.Schema.Type<typeof CanvasDistributeLayout> {}

export const CanvasLayout = Schema.Union(
	[CanvasFlowLayout, CanvasGridLayout, CanvasAlignLayout, CanvasDistributeLayout],
	{ mode: "oneOf" },
);
export type CanvasLayout = typeof CanvasLayout.Type;

const EmptyCanvasLayers = Schema.Array(CanvasLayer)
	.pipe(Schema.mutable)
	.annotate({ default: [], maxItems: CANVAS_LIMITS.maxLayers })
	.pipe(Schema.withDecodingDefaultKey(Effect.succeed([])));
const EmptyCanvasLayouts = Schema.Array(CanvasLayout)
	.pipe(Schema.mutable)
	.annotate({ default: [], maxItems: CANVAS_LIMITS.maxLayouts })
	.pipe(Schema.withDecodingDefaultKey(Effect.succeed([])));
const EmptyCanvasZOrder = Schema.Array(NonEmptyString)
	.pipe(Schema.mutable)
	.annotate({ default: [], maxItems: CANVAS_LIMITS.maxZOrderEntries })
	.pipe(Schema.withDecodingDefaultKey(Effect.succeed([])));

export const CanvasSpec = Schema.Struct({
	kind: Schema.Literal("canvas"),
	version: Schema.Literal(CANVAS_SPEC_VERSION),
	diagramId: NonEmptyString,
	title: NonEmptyString,
	width: PositiveNumber.pipe(Schema.mutableKey),
	height: PositiveNumber.pipe(Schema.mutableKey),
	accentColor: HexColor.pipe(Schema.mutableKey),
	backgroundColor: HexColor.pipe(Schema.mutableKey),
	elements: Schema.Array(CanvasElement)
		.pipe(Schema.mutable)
		.annotate({ maxItems: CANVAS_LIMITS.maxElements }),
	icons: Schema.optionalKey(Schema.Record(Schema.String, CanvasIconAsset)).pipe(Schema.mutableKey),
	layers: EmptyCanvasLayers,
	layouts: EmptyCanvasLayouts,
	zOrder: EmptyCanvasZOrder,
}).annotate({ identifier: undefined });

export interface CanvasSpec extends Schema.Schema.Type<typeof CanvasSpec> {}

export const CanvasValidationIssue = Schema.Struct({
	code: Schema.Literals([
		"duplicate_element_id",
		"duplicate_layer_id",
		"duplicate_z_order_element",
		"empty_canvas",
		"invalid_binding",
		"invalid_composition",
		"invalid_geometry",
		"invalid_icon",
		"invalid_polygon",
		"label_overflow",
		"limit_exceeded",
		"missing_z_order_element",
		"unknown_layout_target",
		"unknown_z_order_element",
	]),
	elementId: Schema.optionalKey(Schema.String),
	message: Schema.String,
	path: Schema.String,
});
export interface CanvasValidationIssue extends Schema.Schema.Type<typeof CanvasValidationIssue> {}

export interface CanvasElementBounds {
	readonly height: number;
	readonly width: number;
	readonly x: number;
	readonly y: number;
}
