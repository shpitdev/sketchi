import { isDiagramIconSlug, isDrawnIconSlug } from "../icon";
import { iconRecipeByteLength, iconRecipeIssues } from "../icon-recipe";
import { boundLabelWidth, estimateTextWidth } from "../geometry/text-metrics";
import { connectorEndpoints } from "./compile";
import { isPositioned } from "./positioned";
import {
	CANVAS_ICON_ELEMENT,
	CANVAS_LIMITS,
	CANVAS_NODE_ICON,
	type CanvasElement,
	type CanvasElementBounds,
	type CanvasFrameElement,
	type CanvasIconAsset,
	type CanvasIconElement,
	type CanvasLineBinding,
	type CanvasNodeIcon,
	type CanvasRendererRole,
	type CanvasShapeElement,
	type CanvasSpec,
	type CanvasTextElement,
	type CanvasValidationIssue,
	canvasIconForm,
} from "./schema";
import { canvasBoundTextBox, canvasBoundTextInset, isCanvasComposedShape } from "./shapes";

const RENDERER_ROLE_NAMES: Readonly<Record<CanvasRendererRole, string>> = {
	"chart-mark": "Chart mark",
	"class-box": "Class box",
	"er-optional": "Optional relationship end",
	"er-table": "Entity table",
	"gantt-mark": "Gantt mark",
	"journey-mark": "Journey mark",
	"quadrant-mark": "Quadrant mark",
	"sequence-activation": "Sequence activation",
	"sequence-lifeline": "Sequence lifeline",
	"state-marker": "State marker",
	swimlane: "Swimlane",
	"swimlane-header": "Swimlane header",
	"timeline-marker": "Timeline marker",
	"venn-set": "Venn set",
	"sankey-mark": "Sankey mark",
	"wireframe-region": "Wireframe region",
	"wireframe-widget": "Wireframe widget",
	zone: "Zone",
};

function findDuplicate(values: readonly string[]): string | undefined {
	const seen = new Set<string>();
	for (const value of values) {
		if (seen.has(value)) return value;
		seen.add(value);
	}
	return undefined;
}

function hasPositiveBounds(element: CanvasElement): boolean {
	return !(
		"width" in element &&
		"height" in element &&
		(!(element.width > 0) || !(element.height > 0))
	);
}

function validateElementLimits(element: CanvasElement, index: number): CanvasValidationIssue[] {
	const issues: CanvasValidationIssue[] = [];
	const path = `elements[${index}]`;
	if (!hasPositiveBounds(element)) {
		issues.push({
			code: "invalid_geometry",
			elementId: element.id,
			message: `Element "${element.id}" must have positive width and height.`,
			path,
		});
	}
	if (
		"points" in element &&
		element.points !== undefined &&
		element.points.length > CANVAS_LIMITS.maxPointsPerElement
	) {
		issues.push({
			code: "limit_exceeded",
			elementId: element.id,
			message: `Element "${element.id}" exceeds ${CANVAS_LIMITS.maxPointsPerElement} points.`,
			path: `${path}.points`,
		});
	}
	if ("text" in element && element.text.length > CANVAS_LIMITS.maxTextLength) {
		issues.push({
			code: "limit_exceeded",
			elementId: element.id,
			message: `Text element "${element.id}" exceeds ${CANVAS_LIMITS.maxTextLength} characters.`,
			path: `${path}.text`,
		});
	}
	if (
		element.type === "node" &&
		element.shape === "polygon" &&
		(!element.points || element.points.length < 3)
	) {
		issues.push({
			code: "invalid_polygon",
			elementId: element.id,
			message: `Polygon "${element.id}" requires at least three points.`,
			path: `${path}.points`,
		});
	}
	if (element.groupIds && element.groupIds.length > CANVAS_LIMITS.maxGroupsPerElement) {
		issues.push({
			code: "limit_exceeded",
			elementId: element.id,
			message: `Element "${element.id}" exceeds ${CANVAS_LIMITS.maxGroupsPerElement} groups.`,
			path: `${path}.groupIds`,
		});
	}
	return issues;
}

const utf8Encoder = new TextEncoder();

function svgByteLength(svg: string): number {
	return utf8Encoder.encode(svg).byteLength;
}

function iconFormBytes(asset: CanvasIconAsset, form: "recipe" | "svg"): number {
	if (form === "svg") return asset.svg === undefined ? 0 : svgByteLength(asset.svg);
	return asset.recipe === undefined ? 0 : iconRecipeByteLength(asset.recipe);
}

/** An embeddable form: an SVG within the per-asset cap, or a drawable recipe. */
function usableIconForm(asset: CanvasIconAsset, form: "recipe" | "svg"): boolean {
	return form === "svg"
		? asset.svg !== undefined && svgByteLength(asset.svg) <= CANVAS_NODE_ICON.maxAssetBytes
		: asset.recipe !== undefined && iconRecipeIssues(asset.recipe).length === 0;
}

/** Vertical space a node icon takes from the top of its label's text box. */
export function canvasNodeIconBand(icon: CanvasNodeIcon | undefined): number {
	return icon ? icon.size + CANVAS_NODE_ICON.gap * 2 : 0;
}

/** Absolute box of a node icon: centered at the top of its bound-text box. */
export function canvasNodeIconBox(
	node: Pick<CanvasShapeElement, "height" | "icon" | "shape" | "width" | "x" | "y">,
): CanvasElementBounds | undefined {
	if (!node.icon) return undefined;
	const inset = canvasBoundTextInset(node);
	return {
		x: node.x + (node.width - node.icon.size) / 2,
		y: node.y + inset.y + CANVAS_NODE_ICON.gap,
		width: node.icon.size,
		height: node.icon.size,
	};
}

/** Absolute box of a standalone icon's mark: the largest square centered in its box. */
export function canvasIconElementBox(
	element: Pick<CanvasIconElement, "height" | "width" | "x" | "y">,
): CanvasElementBounds {
	const size = Math.min(element.width, element.height);
	return {
		x: element.x + (element.width - size) / 2,
		y: element.y + (element.height - size) / 2,
		width: size,
		height: size,
	};
}

export interface DroppedCanvasIcon {
	readonly elementId: string;
	readonly index: number;
	/**
	 * unavailable: no catalog asset; lifeline: sequence lifelines and activation
	 * bars carry no logo;
	 * no_room: the label would no longer fit; budget: per-scene bytes spent.
	 * A standalone icon element is dropped whole.
	 */
	readonly reason: "budget" | "lifeline" | "no_room" | "unavailable";
	readonly slug: string;
}

export interface CanvasIconEmbedding {
	readonly dropped: readonly DroppedCanvasIcon[];
	readonly scene: CanvasSpec;
}

function withoutIcon<Element extends CanvasShapeElement | CanvasFrameElement>(
	element: Element,
): Element {
	const { icon: _icon, ...rest } = element;
	return rest as Element;
}

function canvasLayerVisibility(canvas: CanvasSpec): (element: CanvasElement) => boolean {
	const layersById = new Map(canvas.layers.map((layer) => [layer.id, layer]));
	return (element) => !element.layerId || layersById.get(element.layerId)?.visible !== false;
}

function visibleBoundLabels(
	canvas: CanvasSpec,
	isVisible: (element: CanvasElement) => boolean,
): Map<string, { readonly element: CanvasTextElement; readonly index: number }> {
	const labels = new Map<string, { readonly element: CanvasTextElement; readonly index: number }>();
	for (const [index, element] of canvas.elements.entries()) {
		if (element.type === "text" && element.containerId && isVisible(element)) {
			labels.set(element.containerId, { element, index });
		}
	}
	return labels;
}

/**
 * Whether a node's label overflows its box, using the adapter's label metrics
 * (conversion must not resize a node) and the given icon's band.
 */
function nodeLabelOverflows(
	element: CanvasShapeElement,
	boundLabel: CanvasTextElement | undefined,
	icon: CanvasNodeIcon | undefined,
): boolean {
	const text = boundLabel?.text ?? element.label;
	const fontSize = boundLabel?.fontSize ?? 16;
	const maxWidth = boundLabel ? (boundLabel.maxWidth ?? 160) : Math.max(1, element.width - 24);
	const lines = text.split("\n");
	const estimatedWidth = estimateTextWidth(text, fontSize);
	const textWidth = Math.max(1, Math.min(maxWidth, estimatedWidth));
	const textHeight = Math.ceil(lines.length * fontSize * 1.35);
	// The adapter grows a label box past maxWidth only when glyphs would
	// otherwise outgrow its padded canvas; that growth must still fit.
	const paintedBox = boundLabelWidth(text, fontSize, maxWidth) - fontSize;
	if (paintedBox + 24 > element.width) return true;
	if (icon || isCanvasComposedShape(element.shape)) {
		// A logo node's label must fit Excalidraw's bound-text box under the logo
		// band, and a composed shape's must clear its curves; plain labels keep
		// the original padded-box rule.
		const boundText = canvasBoundTextBox(element);
		return (
			estimatedWidth > boundText.width || textHeight + canvasNodeIconBand(icon) > boundText.height
		);
	}
	return textWidth + 24 > element.width || textHeight + 18 > element.height;
}

/** A drawn slug's recipe as its scene carries it, when the recipe checks. */
function carriedDrawnAsset(canvas: CanvasSpec, slug: string): CanvasIconAsset | undefined {
	if (!isDrawnIconSlug(slug) || !canvas.icons || !Object.hasOwn(canvas.icons, slug)) {
		return undefined;
	}
	const asset = canvas.icons[slug];
	return asset?.recipe && iconRecipeIssues(asset.recipe).length === 0
		? { name: asset.name, recipe: asset.recipe }
		: undefined;
}

/** A scene without some elements, which leave its zOrder and layouts too. */
export function withoutCanvasElements(canvas: CanvasSpec, ids: ReadonlySet<string>): CanvasSpec {
	if (ids.size === 0) return canvas;
	return {
		...canvas,
		elements: canvas.elements.filter((element) => !ids.has(element.id)),
		zOrder: canvas.zOrder.filter((id) => !ids.has(id)),
		layouts: canvas.layouts.flatMap((layout) => {
			const kept = layout.ids.filter((id) => !ids.has(id));
			if (kept.length === layout.ids.length) return [layout];
			return kept.length > 0 ? [{ ...layout, ids: kept }] : [];
		}),
	};
}

/**
 * Embed one asset per referenced icon slug and remove icons that cannot be
 * drawn, so an icon never fails a build and every exported scene renders
 * without a catalog or network. The authored `icons` map is replaced, except
 * that a drawn slug (`drawn/…`) keeps the recipe its scene carries when that
 * recipe checks: nothing else can draw it, and no other slug takes an
 * authored asset. Each icon draws its slug's recipe, or its exact SVG when it
 * asks for one (every icon does with `exactIcons`), falling back to the other
 * form; only the forms drawn are embedded. A logo is dropped from its node
 * when neither form is available, it sits on a sequence lifeline or
 * activation bar, or its label would no longer fit, and a standalone icon
 * element is removed when its mark cannot be drawn; icons past the per-scene
 * byte budget are dropped in element order, which keeps the result
 * deterministic. `assetFor` learns whether the icon stands alone, which may
 * draw marks a node may not, such as wordmarks.
 */
export function embedCanvasIcons(
	canvas: CanvasSpec,
	assetFor: (slug: string, standalone: boolean) => CanvasIconAsset | undefined,
	options: { readonly exactIcons?: boolean } = {},
): CanvasIconEmbedding {
	const icons = new Map<string, CanvasIconAsset>();
	const sources = new Map<string, CanvasIconAsset | undefined>();
	const dropped: DroppedCanvasIcon[] = [];
	const removed = new Set<string>();
	const isVisible = canvasLayerVisibility(canvas);
	const boundLabels = visibleBoundLabels(canvas, isVisible);
	let totalBytes = 0;
	const sourceFor = (slug: string, standalone: boolean) => {
		const key = `${standalone ? "standalone" : "logo"}:${slug}`;
		if (!sources.has(key)) {
			const source = isDiagramIconSlug(slug)
				? (carriedDrawnAsset(canvas, slug) ?? assetFor(slug, standalone))
				: undefined;
			sources.set(
				key,
				source && {
					name: source.name,
					...(source.recipe && usableIconForm(source, "recipe") ? { recipe: source.recipe } : {}),
					...(source.svg !== undefined && usableIconForm(source, "svg") ? { svg: source.svg } : {}),
				},
			);
		}
		return sources.get(key);
	};
	const elements = canvas.elements.map((element, index): CanvasElement => {
		const authored = canvasElementIcon(element);
		if (!authored) return element;
		const standalone = element.type === "icon";
		const icon: CanvasNodeIcon = options.exactIcons ? { ...authored, exact: true } : authored;
		const drop = (reason: DroppedCanvasIcon["reason"]): CanvasElement => {
			dropped.push({ elementId: element.id, index, reason, slug: icon.slug });
			if (element.type === "icon") removed.add(element.id);
			return element.type === "node" || element.type === "frame" ? withoutIcon(element) : element;
		};
		const source = sourceFor(icon.slug, standalone);
		const form = canvasIconForm(icon, source);
		if (!source || !form) return drop("unavailable");
		if (element.type === "node" && element.rendererRole && element.rendererRole !== "zone")
			return drop("lifeline");
		// A group's logo sits beside its name, which its renderer sized to hold both.
		if (
			element.type === "node" &&
			!element.rendererRole &&
			element.shape !== "polygon" &&
			isVisible(element)
		) {
			const label = boundLabels.get(element.id)?.element;
			if (
				nodeLabelOverflows(element, label, icon) &&
				!nodeLabelOverflows(element, label, undefined)
			) {
				return drop("no_room");
			}
		}
		const embedded = icons.get(icon.slug);
		if (embedded?.[form] === undefined) {
			const bytes = iconFormBytes(source, form);
			if (totalBytes + bytes > CANVAS_NODE_ICON.maxTotalAssetBytes) {
				return drop("budget");
			}
			totalBytes += bytes;
			icons.set(icon.slug, {
				...(embedded ?? { name: source.name }),
				[form]: source[form],
			});
		}
		if (!options.exactIcons) return element;
		if (element.type === "icon") return { ...element, exact: true };
		return element.type === "node" || element.type === "frame" ? { ...element, icon } : element;
	});
	const { icons: _authored, ...rest } = withoutCanvasElements({ ...canvas, elements }, removed);
	return {
		dropped,
		scene: icons.size > 0 ? { ...rest, icons: Object.fromEntries(icons) } : rest,
	};
}

/**
 * The mark an element draws: a node's or frame's logo, or a standalone icon's
 * mark at its drawn size.
 */
export function canvasElementIcon(element: CanvasElement): CanvasNodeIcon | undefined {
	if (element.type === "icon") {
		return {
			slug: element.slug,
			size: canvasIconElementBox(element).width,
			...(element.exact ? { exact: true } : {}),
		};
	}
	return element.type === "node" || element.type === "frame" ? element.icon : undefined;
}

function validateIcon(
	canvas: CanvasSpec,
	element: CanvasElement,
	index: number,
): CanvasValidationIssue[] {
	const icon = canvasElementIcon(element);
	if (!icon) return [];
	const standalone = element.type === "icon";
	const path = standalone ? `elements[${index}]` : `elements[${index}].icon`;
	const noun = standalone ? "Icon" : element.type === "frame" ? "Frame" : "Node";
	const sizes = standalone ? CANVAS_ICON_ELEMENT : CANVAS_NODE_ICON;
	const issues: CanvasValidationIssue[] = [];
	if (element.type === "node" && element.rendererRole && element.rendererRole !== "zone") {
		issues.push({
			code: "invalid_icon",
			elementId: element.id,
			message: `${RENDERER_ROLE_NAMES[element.rendererRole]} "${element.id}" cannot carry an icon.`,
			path,
		});
	}
	if (!isDiagramIconSlug(icon.slug)) {
		issues.push({
			code: "invalid_icon",
			elementId: element.id,
			message: `${noun} "${element.id}" has an invalid icon slug "${icon.slug}".`,
			path: `${path}.slug`,
		});
	} else if (!canvas.icons || !Object.hasOwn(canvas.icons, icon.slug)) {
		issues.push({
			code: "invalid_icon",
			elementId: element.id,
			message: `${noun} "${element.id}" references icon "${icon.slug}" without an embedded asset.`,
			path: `${path}.slug`,
		});
	}
	if (!Number.isFinite(icon.size) || icon.size < sizes.minSize || icon.size > sizes.maxSize) {
		issues.push({
			code: "invalid_icon",
			elementId: element.id,
			message: standalone
				? `Icon "${element.id}" must hold a square of ${sizes.minSize}-${sizes.maxSize}: its width and height are both ${sizes.minSize} or more, and the smaller at most ${sizes.maxSize}.`
				: `${noun} "${element.id}" icon size must be ${sizes.minSize}-${sizes.maxSize}.`,
			path: standalone ? `${path}.width` : `${path}.size`,
		});
	}
	return issues;
}

function validateIconAssets(canvas: CanvasSpec): CanvasValidationIssue[] {
	const issues: CanvasValidationIssue[] = [];
	let totalBytes = 0;
	for (const [slug, asset] of Object.entries(canvas.icons ?? {})) {
		const path = `icons.${slug}`;
		if (asset.svg === undefined && asset.recipe === undefined) {
			issues.push({
				code: "invalid_icon",
				message: `Icon asset "${slug}" has neither a recipe nor an SVG.`,
				path,
			});
		}
		if (asset.svg !== undefined) {
			const bytes = svgByteLength(asset.svg);
			totalBytes += bytes;
			if (bytes > CANVAS_NODE_ICON.maxAssetBytes) {
				issues.push({
					code: "limit_exceeded",
					message: `Icon asset "${slug}" exceeds ${CANVAS_NODE_ICON.maxAssetBytes} bytes.`,
					path: `${path}.svg`,
				});
			}
		}
		if (asset.recipe !== undefined) {
			const [problem] = iconRecipeIssues(asset.recipe);
			if (problem) {
				issues.push({
					code: "invalid_icon",
					message: `Icon asset "${slug}" has an undrawable recipe: ${problem}`,
					path: `${path}.recipe`,
				});
			} else {
				totalBytes += iconRecipeByteLength(asset.recipe);
			}
		}
	}
	if (totalBytes > CANVAS_NODE_ICON.maxTotalAssetBytes) {
		issues.push({
			code: "limit_exceeded",
			message: `Icon assets exceed ${CANVAS_NODE_ICON.maxTotalAssetBytes} bytes per canvas.`,
			path: "icons",
		});
	}
	return issues;
}

/** Validate only hard safety and structural invariants; overlap is intentional. */
export function getCanvasValidationIssues(canvas: CanvasSpec): CanvasValidationIssue[] {
	const issues: CanvasValidationIssue[] = [];
	if (canvas.elements.length === 0) {
		issues.push({
			code: "empty_canvas",
			message: "CanvasSpec must contain at least one element.",
			path: "elements",
		});
	}
	if (canvas.elements.length > CANVAS_LIMITS.maxElements) {
		issues.push({
			code: "limit_exceeded",
			message: `Canvas has ${canvas.elements.length} elements, more than the ${CANVAS_LIMITS.maxElements} it may hold.`,
			path: "elements",
		});
	}
	if (canvas.layers.length > CANVAS_LIMITS.maxLayers) {
		issues.push({
			code: "limit_exceeded",
			message: `Canvas exceeds ${CANVAS_LIMITS.maxLayers} layers.`,
			path: "layers",
		});
	}
	if (canvas.layouts.length > CANVAS_LIMITS.maxLayouts) {
		issues.push({
			code: "limit_exceeded",
			message: `Canvas exceeds ${CANVAS_LIMITS.maxLayouts} layout primitives.`,
			path: "layouts",
		});
	}
	if (canvas.width > CANVAS_LIMITS.maxDimension || canvas.height > CANVAS_LIMITS.maxDimension) {
		issues.push({
			code: "limit_exceeded",
			message: `Canvas dimensions may not exceed ${CANVAS_LIMITS.maxDimension}.`,
			path: "width",
		});
	}

	const duplicateElementId = findDuplicate(canvas.elements.map((element) => element.id));
	if (duplicateElementId) {
		issues.push({
			code: "duplicate_element_id",
			elementId: duplicateElementId,
			message: `Duplicate element id "${duplicateElementId}" is not allowed.`,
			path: "elements",
		});
	}
	const duplicateLayerId = findDuplicate(canvas.layers.map((layer) => layer.id));
	if (duplicateLayerId) {
		issues.push({
			code: "duplicate_layer_id",
			message: `Duplicate layer id "${duplicateLayerId}" is not allowed.`,
			path: "layers",
		});
	}
	const duplicateZOrderId = findDuplicate(canvas.zOrder);
	if (duplicateZOrderId) {
		issues.push({
			code: "duplicate_z_order_element",
			elementId: duplicateZOrderId,
			message: `zOrder contains duplicate element "${duplicateZOrderId}".`,
			path: "zOrder",
		});
	}
	// A scene over the element limit is over the zOrder limit too; one issue says it.
	if (
		canvas.zOrder.length > CANVAS_LIMITS.maxZOrderEntries &&
		canvas.elements.length <= CANVAS_LIMITS.maxElements
	) {
		issues.push({
			code: "limit_exceeded",
			message: `zOrder exceeds ${CANVAS_LIMITS.maxZOrderEntries} entries.`,
			path: "zOrder",
		});
	}

	const elementsById = new Map(canvas.elements.map((element) => [element.id, element]));
	const shapes = canvas.elements.filter(
		(element): element is CanvasShapeElement => element.type === "node",
	);
	const endpoints = connectorEndpoints(canvas.elements);
	const duplicateNodeId = findDuplicate([
		...shapes.map((element) => element.nodeId),
		...canvas.elements.flatMap((element) =>
			element.type === "frame" && element.nodeId !== undefined ? [element.nodeId] : [],
		),
	]);
	if (duplicateNodeId) {
		issues.push({
			code: "invalid_binding",
			message: `Duplicate nodeId "${duplicateNodeId}" makes connector bindings ambiguous.`,
			path: "elements",
		});
	}
	const duplicateEdgeId = findDuplicate(
		canvas.elements.flatMap((element) => (element.type === "arrow" ? [element.edgeId] : [])),
	);
	if (duplicateEdgeId) {
		issues.push({
			code: "invalid_binding",
			message: `Duplicate edgeId "${duplicateEdgeId}" makes connector selection ambiguous.`,
			path: "elements",
		});
	}
	const duplicateTextContainer = findDuplicate(
		canvas.elements.flatMap((element) =>
			element.type === "text" && element.containerId ? [element.containerId] : [],
		),
	);
	if (duplicateTextContainer) {
		issues.push({
			code: "invalid_binding",
			elementId: duplicateTextContainer,
			message: `Container "${duplicateTextContainer}" has more than one bound text element.`,
			path: "elements",
		});
	}
	const layerIds = new Set(canvas.layers.map((layer) => layer.id));
	const isLayerVisible = canvasLayerVisibility(canvas);
	const nodeLabelsByContainerId = visibleBoundLabels(canvas, isLayerVisible);
	issues.push(...validateIconAssets(canvas));
	canvas.elements.forEach((element, index) => {
		issues.push(...validateElementLimits(element, index));
		issues.push(...validateIcon(canvas, element, index));
		if (element.type === "node" && element.shape !== "polygon" && isLayerVisible(element)) {
			const boundLabel = nodeLabelsByContainerId.get(element.id);
			if (boundLabel || element.rendererRole === undefined) {
				if (nodeLabelOverflows(element, boundLabel?.element, element.icon)) {
					issues.push({
						code: "label_overflow",
						elementId: boundLabel?.element.id ?? element.id,
						message: `Label does not fit inside node "${element.id}" without changing its geometry.`,
						path: boundLabel ? `elements[${boundLabel.index}].text` : `elements[${index}].label`,
					});
				}
			}
		}
		if (element.frameId) {
			const frame = elementsById.get(element.frameId);
			if (!frame || frame.type !== "frame") {
				issues.push({
					code: "invalid_composition",
					elementId: element.id,
					message: `Element "${element.id}" references missing frame "${element.frameId}".`,
					path: `elements[${index}].frameId`,
				});
			}
		}
		if (element.layerId && !layerIds.has(element.layerId)) {
			issues.push({
				code: "invalid_composition",
				elementId: element.id,
				message: `Element "${element.id}" references missing layer "${element.layerId}".`,
				path: `elements[${index}].layerId`,
			});
		}
		if (element.groupIds && findDuplicate(element.groupIds)) {
			issues.push({
				code: "invalid_composition",
				elementId: element.id,
				message: `Element "${element.id}" contains duplicate group ids.`,
				path: `elements[${index}].groupIds`,
			});
		}
		if (element.type === "text" && element.containerId) {
			const container = elementsById.get(element.containerId);
			if (!container || (container.type !== "node" && container.type !== "arrow")) {
				issues.push({
					code: "invalid_binding",
					elementId: element.id,
					message: `Text "${element.id}" references unsupported container "${element.containerId}".`,
					path: `elements[${index}].containerId`,
				});
			}
		}
		if (element.type === "arrow") {
			if (!endpoints.has(element.sourceNodeId)) {
				issues.push({
					code: "invalid_binding",
					elementId: element.id,
					message: `Connector "${element.id}" references missing source "${element.sourceNodeId}".`,
					path: `elements[${index}].sourceNodeId`,
				});
			}
			if (!endpoints.has(element.targetNodeId)) {
				issues.push({
					code: "invalid_binding",
					elementId: element.id,
					message: `Connector "${element.id}" references missing target "${element.targetNodeId}".`,
					path: `elements[${index}].targetNodeId`,
				});
			}
		}
		if (element.type === "line") {
			const bindings: Array<
				readonly ["startBinding" | "endBinding", CanvasLineBinding | undefined]
			> = [
				["startBinding", element.startBinding],
				["endBinding", element.endBinding],
			];
			for (const [bindingName, binding] of bindings) {
				const target = binding ? elementsById.get(binding.elementId) : undefined;
				if (binding && (!target || (target.type !== "node" && target.type !== "frame"))) {
					issues.push({
						code: "invalid_binding",
						elementId: element.id,
						message: `Line "${element.id}" references missing binding "${binding.elementId}".`,
						path: `elements[${index}].${bindingName}`,
					});
				}
			}
		}
	});

	const zOrderIds = new Set(canvas.zOrder);
	for (const element of canvas.elements) {
		if (!zOrderIds.has(element.id)) {
			issues.push({
				code: "missing_z_order_element",
				elementId: element.id,
				message: `Element "${element.id}" is missing from zOrder.`,
				path: "zOrder",
			});
		}
	}
	for (const id of canvas.zOrder) {
		if (!elementsById.has(id)) {
			issues.push({
				code: "unknown_z_order_element",
				elementId: id,
				message: `zOrder references missing element "${id}".`,
				path: "zOrder",
			});
		}
	}
	for (const [index, layout] of canvas.layouts.entries()) {
		for (const id of layout.ids) {
			const element = elementsById.get(id);
			if (!element || !isPositioned(element)) {
				issues.push({
					code: "unknown_layout_target",
					elementId: id,
					message: `Layout references missing or non-positioned element "${id}".`,
					path: `layouts[${index}].ids`,
				});
			}
		}
	}
	for (const frame of canvas.elements.filter(
		(element): element is CanvasFrameElement => element.type === "frame",
	)) {
		const visited = new Set([frame.id]);
		let parentId = frame.frameId;
		while (parentId) {
			if (visited.has(parentId)) {
				issues.push({
					code: "invalid_composition",
					elementId: frame.id,
					message: `Frame "${frame.id}" participates in a frame nesting cycle.`,
					path: "elements",
				});
				break;
			}
			visited.add(parentId);
			const parent = elementsById.get(parentId);
			parentId = parent?.type === "frame" ? parent.frameId : undefined;
		}
	}
	return issues;
}
