import {
	boundLabelWidth,
	type CanvasElement as SceneElement,
	type CanvasTextElement as TextSceneElement,
	type CanvasSpec,
} from "@sketchi/drawing";

import { isWireframeInteractive, WIREFRAME_SPACING } from "./layout/device-metrics";
import { type WireframeLayout, type WireframeLayoutComponent } from "./layout/screen-layout";

interface Bounds {
	readonly left: number;
	readonly top: number;
	readonly right: number;
	readonly bottom: number;
}

export interface WireframeLayoutIssue {
	readonly code:
		| "outside-frame"
		| "frames-overlap"
		| "shapes-overlap"
		| "text-crosses-shape"
		| "texts-overlap"
		| "text-outside-component"
		| "arrow-crosses";
	readonly elementIds: readonly string[];
	readonly message: string;
}

const TOLERANCE = 0.5;

/** The box Excalidraw stores for a text element, as the adapter sizes it. */
function wireframeTextBounds(
	text: TextSceneElement,
	container?: { x: number; y: number; width: number; height: number },
): Bounds {
	const width = boundLabelWidth(text.text, text.fontSize, text.maxWidth ?? 160);
	const height = Math.ceil(
		text.text.split("\n").length * text.fontSize * (text.lineHeight ?? 1.35),
	);
	const centerX = container ? container.x + container.width / 2 : text.x;
	const centerY = container ? container.y + container.height / 2 : text.y;
	return {
		left: centerX - width / 2,
		top: centerY - height / 2,
		right: centerX + width / 2,
		bottom: centerY + height / 2,
	};
}

function elementBounds(element: SceneElement, byId: ReadonlyMap<string, SceneElement>): Bounds {
	if (element.type === "text") {
		const container = element.containerId ? byId.get(element.containerId) : undefined;
		return wireframeTextBounds(element, container?.type === "node" ? container : undefined);
	}
	if (element.type === "line" || element.type === "arrow") {
		const xs = element.points.map((point) => point.x);
		const ys = element.points.map((point) => point.y);
		return {
			left: Math.min(...xs),
			top: Math.min(...ys),
			right: Math.max(...xs),
			bottom: Math.max(...ys),
		};
	}
	return {
		left: element.x,
		top: element.y,
		right: element.x + element.width,
		bottom: element.y + element.height,
	};
}

const inside = (inner: Bounds, outer: Bounds, tolerance = TOLERANCE) =>
	inner.left >= outer.left - tolerance &&
	inner.top >= outer.top - tolerance &&
	inner.right <= outer.right + tolerance &&
	inner.bottom <= outer.bottom + tolerance;

const apart = (a: Bounds, b: Bounds, tolerance = TOLERANCE) =>
	a.right <= b.left + tolerance ||
	b.right <= a.left + tolerance ||
	a.bottom <= b.top + tolerance ||
	b.bottom <= a.top + tolerance;

/** A component's own group: the first group of each of its elements. */
const ownGroup = (element: SceneElement) => element.groupIds?.[0];

/**
 * Layout defects a drawn wireframe shows, read from its scene alone: an
 * element outside its screen's frame, overlapping frames, two shapes that
 * overlap without one holding the other, text crossing a shape's border or
 * another text, and a component's text outside its own outline. A modal's
 * backdrop and everything over it are drawn over the screen on purpose.
 */
export function wireframeLayoutIssues(scene: CanvasSpec): WireframeLayoutIssue[] {
	const reading = readScene(scene);
	return [
		...frameIssues(reading),
		...shapeIssues(reading),
		...textIssues(reading),
		...arrowIssues(reading),
	];
}

interface SceneReading {
	readonly scene: CanvasSpec;
	readonly byId: ReadonlyMap<string, SceneElement>;
	readonly bounds: ReadonlyMap<string, Bounds>;
	readonly layers: ReadonlyMap<string, number>;
	readonly shapes: readonly SceneElement[];
}

function readScene(scene: CanvasSpec): SceneReading {
	const byId = new Map(scene.elements.map((element) => [element.id, element]));
	const bounds = new Map(
		scene.elements.map((element) => [element.id, elementBounds(element, byId)]),
	);
	// Everything a modal's backdrop covers sits under the overlay; only the rest is compared.
	const layers = new Map<string, number>();
	let layer = 0;
	for (const element of scene.elements) {
		if (element.type === "node" && element.kind === "wireframe:scrim") layer += 1;
		layers.set(element.id, layer);
	}
	const shapes = scene.elements.filter(
		(element) => element.type === "node" && element.kind !== "wireframe:scrim",
	);
	return { scene, byId, bounds, layers, shapes };
}

function sameLayer(reading: SceneReading, a: SceneElement, b: SceneElement): boolean {
	return a.frameId === b.frameId && reading.layers.get(a.id) === reading.layers.get(b.id);
}

function frameIssues({ scene, bounds }: SceneReading): WireframeLayoutIssue[] {
	const issues: WireframeLayoutIssue[] = [];
	const frames = scene.elements.filter((element) => element.type === "frame");
	for (const [index, frame] of frames.entries())
		for (const other of frames.slice(index + 1))
			if (!apart(bounds.get(frame.id)!, bounds.get(other.id)!))
				issues.push({
					code: "frames-overlap",
					elementIds: [frame.id, other.id],
					message: `Screens "${frame.name ?? frame.id}" and "${other.name ?? other.id}" overlap.`,
				});
	for (const element of scene.elements) {
		if (!element.frameId) continue;
		const frame = bounds.get(element.frameId);
		if (frame && !inside(bounds.get(element.id)!, frame))
			issues.push({
				code: "outside-frame",
				elementIds: [element.id, element.frameId],
				message: `"${element.id}" reaches outside its screen.`,
			});
	}
	return issues;
}

function shapeIssues(reading: SceneReading): WireframeLayoutIssue[] {
	const { bounds, shapes } = reading;
	const issues: WireframeLayoutIssue[] = [];
	for (const [index, shape] of shapes.entries()) {
		const box = bounds.get(shape.id)!;
		for (const other of shapes.slice(index + 1)) {
			if (!sameLayer(reading, shape, other) || ownGroup(shape) === ownGroup(other)) continue;
			const otherBox = bounds.get(other.id)!;
			if (!apart(box, otherBox) && !inside(box, otherBox) && !inside(otherBox, box))
				issues.push({
					code: "shapes-overlap",
					elementIds: [shape.id, other.id],
					message: `"${shape.id}" and "${other.id}" overlap.`,
				});
		}
	}
	return issues;
}

function textIssues(reading: SceneReading): WireframeLayoutIssue[] {
	const { scene, byId, bounds, shapes } = reading;
	const issues: WireframeLayoutIssue[] = [];
	const texts = scene.elements.filter((element) => element.type === "text");
	for (const [index, text] of texts.entries()) {
		const box = bounds.get(text.id)!;
		for (const shape of shapes) {
			if (!sameLayer(reading, text, shape) || text.containerId === shape.id) continue;
			const shapeBox = bounds.get(shape.id)!;
			if (!apart(box, shapeBox) && !inside(box, shapeBox))
				issues.push({
					code: "text-crosses-shape",
					elementIds: [text.id, shape.id],
					message: `Text "${text.text.replace(/\n/gu, " ")}" crosses the border of "${shape.id}".`,
				});
		}
		for (const other of texts.slice(index + 1))
			if (sameLayer(reading, text, other) && !apart(box, bounds.get(other.id)!))
				issues.push({
					code: "texts-overlap",
					elementIds: [text.id, other.id],
					message: `Texts "${text.text.replace(/\n/gu, " ")}" and "${other.text.replace(/\n/gu, " ")}" overlap.`,
				});
		// A component whose outline is its own box keeps its words inside it.
		const outline = byId.get(`${text.id.slice(0, text.id.lastIndexOf(":"))}:box`);
		if (
			outline?.type === "node" &&
			ownGroup(outline) === ownGroup(text) &&
			!inside(box, bounds.get(outline.id)!) &&
			outline.kind !== "wireframe:checkbox" &&
			outline.kind !== "wireframe:radio" &&
			outline.kind !== "wireframe:icon" &&
			!isFieldLabel(text)
		)
			issues.push({
				code: "text-outside-component",
				elementIds: [text.id, outline.id],
				message: `Text "${text.text.replace(/\n/gu, " ")}" spills out of "${outline.id}".`,
			});
	}
	return issues;
}

function segmentCrosses(
	from: { x: number; y: number },
	to: { x: number; y: number },
	box: Bounds,
): boolean {
	const left = Math.min(from.x, to.x);
	const right = Math.max(from.x, to.x);
	const top = Math.min(from.y, to.y);
	const bottom = Math.max(from.y, to.y);
	return (
		left < box.right - TOLERANCE &&
		right > box.left + TOLERANCE &&
		top < box.bottom - TOLERANCE &&
		bottom > box.top + TOLERANCE
	);
}

// A navigation arrow crosses nothing but the containers around its control on the way out.
function arrowIssues({ scene, bounds, layers }: SceneReading): WireframeLayoutIssue[] {
	const issues: WireframeLayoutIssue[] = [];
	for (const arrow of scene.elements) {
		if (arrow.type !== "arrow") continue;
		const source = scene.elements.find(
			(element) => element.type === "node" && element.nodeId === arrow.sourceNodeId,
		);
		const sourceBox = source ? bounds.get(source.id) : undefined;
		for (const element of scene.elements) {
			if (element.type !== "node" && element.type !== "text") continue;
			if (element === source || (source && element.groupIds?.[0] === source.groupIds?.[0]))
				continue;
			// What a modal's backdrop dims lies under an arrow from the modal.
			if (
				source &&
				element.frameId === source.frameId &&
				(layers.get(element.id) ?? 0) < (layers.get(source.id) ?? 0)
			)
				continue;
			const box = bounds.get(element.id)!;
			if (element.type === "node" && sourceBox && inside(sourceBox, box)) continue;
			if (element.type === "node" && element.opacity === 0) continue;
			for (let index = 1; index < arrow.points.length; index += 1)
				if (segmentCrosses(arrow.points[index - 1]!, arrow.points[index]!, box)) {
					issues.push({
						code: "arrow-crosses",
						elementIds: [arrow.id, element.id],
						message: `Arrow "${arrow.id}" crosses "${element.id}".`,
					});
					break;
				}
		}
	}
	return issues;
}

/** A field's label sits above its box, and a control's beside it, by design. */
const isFieldLabel = (text: TextSceneElement) => text.id.endsWith(":label") && !text.containerId;

export interface WireframeBoxIssue {
	readonly code:
		| "outside-parent"
		| "outside-screen"
		| "siblings-overlap"
		| "gap-off-scale"
		| "uneven-gap"
		| "small-touch-target"
		| "screen-widened";
	readonly paths: readonly string[];
	readonly screen: string;
	readonly message: string;
}

/** The least height of a target a finger hits on a phone. */
const WIREFRAME_TOUCH_TARGET = 44;

/**
 * Defects in the boxes a wireframe lays out: a child outside its parent or a
 * component outside its screen, siblings that overlap, a gap between
 * siblings off the spacing scale or unlike the gap its container sets, a
 * control on a phone shorter than a touch target, and a screen wider than
 * its device.
 */
export function wireframeBoxIssues(layout: WireframeLayout): WireframeBoxIssue[] {
	const issues: WireframeBoxIssue[] = [];
	for (const screen of layout.screens) {
		const push: BoxIssueSink = (code, paths, message) =>
			issues.push({ code, paths, screen: screen.id, message });
		if (screen.widened)
			push(
				"screen-widened",
				[],
				`Screen "${screen.id}" grew past its device's width to fit a word.`,
			);
		const byPath = new Map(screen.components.map((component) => [component.path, component]));
		const children = placementIssues(screen, byPath, push);
		for (const [parentPath, siblings] of children) {
			siblingOverlaps(siblings, push);
			const parent = parentPath === undefined ? undefined : byPath.get(parentPath);
			if (parent?.flow) spacingIssues(parent, parent.flow, siblings, push);
		}
	}
	return issues;
}

type BoxIssueSink = (
	code: WireframeBoxIssue["code"],
	paths: readonly string[],
	message: string,
) => void;

type WireframeLayoutScreen = WireframeLayout["screens"][number];

const asBounds = (box: WireframeLayoutComponent["box"]): Bounds => ({
	left: box.x,
	top: box.y,
	right: box.x + box.width,
	bottom: box.y + box.height,
});

function placementIssues(
	screen: WireframeLayoutScreen,
	byPath: ReadonlyMap<string, WireframeLayoutComponent>,
	push: BoxIssueSink,
): Map<string | undefined, WireframeLayoutComponent[]> {
	const frame = asBounds(screen.frame);
	const children = new Map<string | undefined, WireframeLayoutComponent[]>();
	for (const component of screen.components) {
		const list = children.get(component.parent) ?? [];
		list.push(component);
		children.set(component.parent, list);
		const box = asBounds(component.box);
		if (!inside(box, frame))
			push(
				"outside-screen",
				[component.path],
				`The ${component.type} at ${component.path} reaches outside its screen.`,
			);
		const parent = component.parent === undefined ? undefined : byPath.get(component.parent);
		if (parent && !inside(box, asBounds(parent.box)))
			push(
				"outside-parent",
				[component.path, parent.path],
				`The ${component.type} at ${component.path} reaches outside its ${parent.type}.`,
			);
		if (
			screen.device === "mobile" &&
			isWireframeInteractive(component.type) &&
			component.box.height < WIREFRAME_TOUCH_TARGET - TOLERANCE
		)
			push(
				"small-touch-target",
				[component.path],
				`The ${component.type} at ${component.path} is ${component.box.height} tall, under a ${WIREFRAME_TOUCH_TARGET} px touch target.`,
			);
	}
	return children;
}

function siblingOverlaps(siblings: readonly WireframeLayoutComponent[], push: BoxIssueSink): void {
	for (const [index, sibling] of siblings.entries())
		for (const other of siblings.slice(index + 1))
			if (sibling.overlay === other.overlay && !apart(asBounds(sibling.box), asBounds(other.box)))
				push(
					"siblings-overlap",
					[sibling.path, other.path],
					`The ${sibling.type} at ${sibling.path} overlaps the ${other.type} at ${other.path}.`,
				);
}

function spacingIssues(
	parent: WireframeLayoutComponent,
	flow: NonNullable<WireframeLayoutComponent["flow"]>,
	siblings: readonly WireframeLayoutComponent[],
	push: BoxIssueSink,
): void {
	if (!(WIREFRAME_SPACING as readonly number[]).includes(flow.gap))
		push(
			"gap-off-scale",
			[parent.path],
			`The ${parent.type} at ${parent.path} spaces its children ${flow.gap} apart, off the spacing scale.`,
		);
	const lines = siblingLines(flow, siblings);
	if (flow.axis === "column") {
		const ordered = siblings.toSorted((a, b) => a.box.y - b.box.y);
		for (const [index, next] of ordered.slice(1).entries()) {
			const previous = ordered[index]!;
			const gap = next.box.y - (previous.box.y + previous.box.height);
			if (Math.abs(gap - flow.gap) > TOLERANCE)
				push(
					"uneven-gap",
					[previous.path, next.path],
					`The ${parent.type} at ${parent.path} sets ${flow.gap} between children; ${previous.path} and ${next.path} sit ${gap} apart.`,
				);
		}
		return;
	}
	for (const line of lines) {
		if (flow.spread) continue;
		const ordered = line.toSorted((a, b) => a.box.x - b.box.x);
		for (const [index, next] of ordered.slice(1).entries()) {
			const previous = ordered[index]!;
			const gap = next.box.x - (previous.box.x + previous.box.width);
			// A grid's cells are even; a widget that hugs its text leaves its cell's rest empty.
			if (flow.axis === "grid" ? gap < flow.gap - TOLERANCE : Math.abs(gap - flow.gap) > TOLERANCE)
				push(
					"uneven-gap",
					[previous.path, next.path],
					`The ${parent.type} at ${parent.path} sets ${flow.gap} between children; ${previous.path} and ${next.path} sit ${gap} apart.`,
				);
		}
	}
	for (const [index, next] of lines.slice(1).entries()) {
		const previous = lines[index]!;
		const gap =
			Math.min(...next.map((member) => member.box.y)) -
			Math.max(...previous.map((member) => member.box.y + member.box.height));
		if (gap < flow.gap - TOLERANCE)
			push(
				"uneven-gap",
				[previous[0]!.path, next[0]!.path],
				`The ${parent.type} at ${parent.path} sets ${flow.gap} between lines; two of its lines sit ${gap} apart.`,
			);
	}
}

// Siblings on one line: a column holds one per line; rows and grids share a line where their boxes share height.
function siblingLines(
	flow: NonNullable<WireframeLayoutComponent["flow"]>,
	siblings: readonly WireframeLayoutComponent[],
): WireframeLayoutComponent[][] {
	const lines: WireframeLayoutComponent[][] = [];
	for (const sibling of siblings.toSorted((a, b) => a.box.y - b.box.y || a.box.x - b.box.x)) {
		const line =
			flow.axis === "column"
				? undefined
				: lines.find((members) =>
						members.some(
							(member) =>
								member.box.y < sibling.box.y + sibling.box.height &&
								sibling.box.y < member.box.y + member.box.height,
						),
					);
		if (line) line.push(sibling);
		else lines.push([sibling]);
	}
	return lines;
}
