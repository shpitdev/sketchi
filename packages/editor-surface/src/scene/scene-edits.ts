import {
	canvasNodeIconBox,
	type CanvasPoint,
	canvasShapeOutline,
	canvasShapeStrokes,
	estimateTextWidth,
	fnv1a32,
	SKETCHI_DIAGRAM_PALETTE,
} from "@sketchi/drawing";

import { withLabelsClear, withLabelsOnArrows } from "./arrow-labels";
import {
	commonStroke,
	drawnBetween,
	isRouted,
	joinedBy,
	selfMessageSide,
	soleBarOfLoop,
	withArrowListed,
	withArrowsFollowing,
} from "./attached-arrows";
import {
	anchoredOnRoute,
	besideRoute,
	labelAnchorAt,
	LOOP_LABEL_GAP,
	middleOfRoute,
	nearestOnRoute,
	type Route,
	roomAlong,
	routeLength,
} from "./connector-routes";
import { ringedEnds } from "./end-marks";
import {
	fittedLabel,
	fontSizeOf,
	holdAcross,
	iconsOf,
	labelPlace,
	MINIMUM_SIDE,
	shownText,
	textSize,
	typedText,
	wrappedWords,
} from "./label-layout";
import { anchorOf, unclearedLabel, withoutAnchor } from "./label-places";
import { SIDE_MARGIN } from "./message-routes";
import { movedLabel } from "./native-arrow-labels";
import {
	angleOf,
	ARROW_ENDS,
	type ArrowEnd,
	type Binding,
	bindingOf,
	boundElementsOf,
	type Box,
	boxOf,
	changed,
	composedShapeOf,
	containerIdOf,
	drawnBoxOf,
	type DrawingScene,
	elementById,
	frameIdOf,
	groupIdsOf,
	isArrow,
	isBindable,
	isBox,
	isContainer,
	isFrame,
	isHeld,
	isLine,
	isLocked,
	isNodeIcon,
	isShapeStroke,
	isSketchiMade,
	isText,
	labelOf,
	localPointsOf,
	middleOfBox,
	outermostGroupOf,
	ownerOf,
	replaced,
	routeFields,
	routeOf,
	type SceneElement,
	sequenceHeaderIdOf,
	shifted,
	stringOr,
	unionOf,
} from "./scene-elements";

export type NewShape = "diamond" | "ellipse" | "rectangle";

export const NEW_SHAPE_SIZE = { width: 184, height: 72 } as const;
const SMALLEST_SIDE = 8;
const FREE_TEXT_MAX_WIDTH = 320;
const NEW_LABEL = { fontSize: 14, lineHeight: 1.35 } as const;
const CONNECTOR_LABEL = { fontSize: 13, nativeWidth: 80 } as const;
/** A label beside its line is as wide as one Sketchi draws, but no wider than the level run it is over. */
const BESIDE_LABEL = { endRoom: 16, maxWidth: 160, minWidth: 80 } as const;
const NEW_TEXT_SIZE = 20;
const HANDWRITTEN = 5;
const INDEX_DIGITS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";

/** Everything that goes where these go: frame members, labels, logos and drawn outlines. */
export function withParts(scene: DrawingScene, ids: ReadonlySet<string>): ReadonlySet<string> {
	const all = new Set(ids);
	const inFrames = scene.elements.filter((element) => {
		const frameId = frameIdOf(element);
		return frameId !== undefined && ids.has(frameId);
	});
	for (const { id } of inFrames) all.add(id);
	for (const element of scene.elements) {
		const owner = ownerOf(scene, element);
		if (owner !== undefined && all.has(owner)) all.add(element.id);
	}
	return all;
}

/** What editing these changes: the same, without anything locked. */
export function editedWith(scene: DrawingScene, ids: ReadonlySet<string>): ReadonlySet<string> {
	const all = withParts(scene, ids);
	return new Set(
		scene.elements.flatMap((element) =>
			all.has(element.id) && !isHeld(scene, element) ? [element.id] : [],
		),
	);
}

export function moveElements(
	scene: DrawingScene,
	ids: ReadonlySet<string>,
	delta: CanvasPoint,
): DrawingScene {
	if (delta.x === 0 && delta.y === 0) return scene;
	const moved = editedWith(scene, ids);
	const next = replaced(scene, (element) => {
		if (!moved.has(element.id) || isArrow(element)) return element;
		const owner = ownerOf(scene, element);
		const isOnArrow = owner !== undefined && elementById(scene, owner)?.type === "arrow";
		return isOnArrow ? element : shifted(element, delta);
	});
	return withArrowsFollowing(scene, next, moved, delta);
}

export const moveLabel = (scene: DrawingScene, labelId: string, delta: CanvasPoint) =>
	replaced(scene, (element) =>
		element.id === labelId && !isLocked(element)
			? withoutAnchor(movedLabel(scene, element, delta))
			: element,
	);

/**
 * Joins what moved to the frame it now sits in: Excalidraw clips a frame's members to its edges.
 * What moved of a group goes by its shared middle, so a frame's edge never splits it; an arrow
 * between its shapes goes with them.
 */
export function reframed(scene: DrawingScene, ids: ReadonlySet<string>): DrawingScene {
	const frames = scene.elements.filter(isFrame).toReversed();
	if (frames.length === 0) return scene;
	const homes = new Map<string, string | null>();
	const groups = new Map<SceneElement | string, SceneElement[]>();
	const movedTogether: SceneElement[][] = [];
	const joiningArrows: SceneElement[] = [];
	for (const element of scene.elements) {
		const wasLeftBehind = isLocked(element) && ids.has(frameIdOf(element) ?? "");
		if (isFrame(element) || (!ids.has(element.id) && !wasLeftBehind)) continue;
		if (isArrow(element) && ARROW_ENDS.some((end) => bindingOf(element, end))) {
			if (ids.has(element.id)) joiningArrows.push(element);
			continue;
		}
		const headerId = sequenceHeaderIdOf(element) ?? element.id;
		const lead = (ids.has(headerId) && elementById(scene, headerId)) || element;
		const group = ids.has(element.id) ? (outermostGroupOf(scene, lead) ?? lead) : undefined;
		const known = group === undefined ? undefined : groups.get(group);
		known?.push(element);
		if (known) continue;
		const members = [element];
		movedTogether.push(members);
		if (group !== undefined) groups.set(group, members);
	}
	for (const members of movedTogether) {
		const { x, y } = middleOfBox(unionOf(members.map(drawnBoxOf))!);
		const home = frames.find((frame) => {
			const box = boxOf(frame);
			return x >= box.x && x <= box.x + box.width && y >= box.y && y <= box.y + box.height;
		});
		for (const { id } of members) homes.set(id, home?.id ?? null);
	}
	for (const arrow of joiningArrows) {
		const group = outermostGroupOf(scene, arrow);
		const [member] = (group === undefined ? undefined : groups.get(group)) ?? [];
		if (!member) continue;
		const { end, start } = joinedBy(scene, arrow);
		const isWithinGroup = [start, end].every(
			(shape) => !shape || (ids.has(shape.id) && outermostGroupOf(scene, shape) === group),
		);
		if (isWithinGroup) homes.set(arrow.id, homes.get(member.id) ?? null);
	}
	const inFrame = (element: SceneElement, home: string | null) =>
		(frameIdOf(element) ?? null) === home ? element : changed(element, { frameId: home });
	const joined = replaced(scene, (element) => {
		const home = homes.get(ownerOf(scene, element) ?? element.id);
		return home === undefined ? element : inFrame(element, home);
	});
	return replaced(joined, (element) => {
		const arrowId = isText(element) ? ownerOf(joined, element) : element.id;
		const arrow = arrowId === undefined ? undefined : elementById(joined, arrowId);
		const frameId = arrow && isArrow(arrow) ? frameIdOf(arrow) : undefined;
		if (!arrow || frameId === undefined) return element;
		const { end, start } = joinedBy(joined, arrow);
		const hasLeft = [start, end].some(
			(shape) => shape && homes.has(shape.id) && frameIdOf(shape) !== frameId,
		);
		return hasLeft ? inFrame(element, null) : element;
	});
}

const scaledPoints = (element: SceneElement, across: number, down: number) => {
	const points = element["points"];
	return Array.isArray(points)
		? { points: localPointsOf(element).map(([x, y]) => [x * across, y * down]) }
		: {};
};

/** Stretches an element's own box to `box`; a line or stroke keeps its shape within it. */
function stretched(element: SceneElement, box: Box): SceneElement {
	const from = boxOf(element);
	const [across, down] = [box.width / (from.width || 1), box.height / (from.height || 1)];
	const [x, y] = localPointsOf(element).length > 0 ? originOf(element) : [from.x, from.y];
	return changed(element, {
		...scaledPoints(element, across, down),
		height: box.height,
		width: box.width,
		x: box.x + (x - from.x) * across,
		y: box.y + (y - from.y) * down,
	});
}

const originOf = (element: SceneElement): readonly [x: number, y: number] => {
	const [first] = localPointsOf(element);
	const box = boxOf(element);
	const left = Math.min(...localPointsOf(element).map(([x]) => x));
	const top = Math.min(...localPointsOf(element).map(([, y]) => y));
	return first ? [box.x - left, box.y - top] : [box.x, box.y];
};

const boxesMatch = (a: Box, b: Box) =>
	a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;

/** Carries a grouped part, such as a table's rows, along with the shape it sits inside. */
function rescaled(part: SceneElement, from: Box, to: Box): SceneElement {
	const [across, down] = [to.width / from.width, to.height / from.height];
	const box = boxOf(part);
	const middle = middleOfBox(box);
	const at = {
		x: to.x + (middle.x - from.x) * across,
		y: to.y + (middle.y - from.y) * down,
	};
	if (isText(part)) {
		const x = part["textAlign"] === "left" ? to.x - from.x : at.x - middle.x;
		return shifted(part, { x, y: at.y - middle.y });
	}
	const keepsSize =
		part.type === "image" ||
		(part.type === "ellipse" && Math.abs(box.width - box.height) < 0.01) ||
		isNodeIcon(part);
	const [width, height] = keepsSize
		? [box.width, box.height]
		: [box.width * across, box.height * down];
	return stretched(part, { x: at.x - width / 2, y: at.y - height / 2, width, height });
}

function sitsInside(scene: DrawingScene, part: SceneElement, node: SceneElement): boolean {
	if (part.id === node.id || isArrow(part) || isHeld(scene, part) || !isSketchiMade(node))
		return false;
	if (ownerOf(scene, part) === node.id) return false;
	const groups = groupIdsOf(node);
	if (!groupIdsOf(part).some((id) => groups.includes(id))) return false;
	const [inner, outer] = [boxOf(part), boxOf(node)];
	return (
		inner.x >= outer.x &&
		inner.y >= outer.y &&
		inner.x + inner.width <= outer.x + outer.width &&
		inner.y + inner.height <= outer.y + outer.height
	);
}

/** The strokes that draw a shape such as a cylinder, redrawn for its new box. */
function redrawnOutline(
	scene: DrawingScene,
	node: SceneElement,
	box: Box,
): ReadonlyMap<string, SceneElement> {
	const shape = composedShapeOf(node);
	const strokes = scene.elements.filter(
		(element) => isShapeStroke(element) && ownerOf(scene, element) === node.id,
	);
	if (!shape || strokes.length === 0) return new Map();
	const drawn = canvasShapeStrokes({ ...box, shape }).map(({ points }) => points);
	const outlines =
		strokes.length === drawn.length + 1 ? [canvasShapeOutline({ ...box, shape }), ...drawn] : drawn;
	return new Map(
		strokes.map((stroke, index) => {
			const points = strokes.length === outlines.length ? outlines[index] : undefined;
			return [
				stroke.id,
				points ? changed(stroke, routeFields(points)) : rescaled(stroke, boxOf(node), box),
			];
		}),
	);
}

/** How far a shape's logo moves when the shape becomes `box`. */
function iconShift(scene: DrawingScene, node: SceneElement, box: Box): CanvasPoint {
	const size = unionOf(iconsOf(scene, node).map(boxOf))?.width ?? 0;
	const shape =
		composedShapeOf(node) ??
		(node.type === "ellipse" || node.type === "diamond" ? node.type : "rectangle");
	const placeIn = (inside: Box) =>
		canvasNodeIconBox({ ...inside, icon: { size, slug: "logo" }, shape }) ?? inside;
	const [from, to] = [placeIn(boxOf(node)), placeIn(box)];
	return { x: to.x - from.x, y: to.y - from.y };
}

interface PlacedWords {
	readonly height: number;
	readonly text: string;
	readonly typed: string;
	readonly width: number;
}

function withBox(
	scene: DrawingScene,
	node: SceneElement,
	box: Box,
	words?: PlacedWords,
): DrawingScene {
	const label = labelOf(scene, node.id);
	const isResized = !boxesMatch(boxOf(node), box);
	const outline = isResized ? redrawnOutline(scene, node, box) : new Map<string, SceneElement>();
	const icons = isResized ? new Set(iconsOf(scene, node).map(({ id }) => id)) : new Set<string>();
	const logo = icons.size > 0 ? iconShift(scene, node, box) : { x: 0, y: 0 };
	const next = replaced(scene, (element) => {
		if (element.id === node.id) return isResized ? stretched(element, box) : element;
		if (element.id === label?.id) {
			const size = words ?? boxOf(element);
			const place = labelPlace(node, box, element, size);
			const isSame =
				(!words || (words.text === shownText(element) && words.typed === typedText(element))) &&
				place.x === boxOf(element).x &&
				place.y === boxOf(element).y;
			if (isSame) return element;
			return changed(element, {
				...place,
				...(words
					? {
							height: words.height,
							originalText: words.typed,
							text: words.text,
							width: words.width,
						}
					: {}),
			});
		}
		if (!isResized) return element;
		if (icons.has(element.id)) return shifted(element, logo);
		const stroke = outline.get(element.id);
		if (stroke) return stroke;
		if (sitsInside(scene, element, node)) return rescaled(element, boxOf(node), box);
		return element;
	});
	return withArrowsFollowing(scene, next);
}

/** The smallest a shape can get before the text grouped inside it, such as a table's rows, spills out. */
function smallestAround(scene: DrawingScene, node: SceneElement): readonly [number, number] {
	const box = boxOf(node);
	let [across, down] = [0, 0];
	for (const part of scene.elements) {
		if (!sitsInside(scene, part, node)) continue;
		const inner = boxOf(part);
		if (isText(part) && containerIdOf(part) === undefined) {
			const { x, y } = middleOfBox(inner);
			const [left, top] = [x - box.x, y - box.y];
			across = Math.max(
				across,
				part["textAlign"] === "left"
					? (left + inner.width / 2) / box.width
					: (inner.width / 2 + 12) / Math.min(left, box.width - left),
			);
			down = Math.max(down, inner.height / 2 / Math.min(top, box.height - top));
		}
		const label = isContainer(part) ? labelOf(scene, part.id) : undefined;
		if (!label) continue;
		const size = boxOf(label);
		across = Math.max(across, (size.width + 24) / inner.width);
		down = Math.max(down, (size.height + 18) / inner.height);
	}
	const least = isContainer(node) ? MINIMUM_SIDE : SMALLEST_SIDE;
	return [
		Math.min(box.width, Math.max(Math.ceil(box.width * across), least)),
		Math.min(box.height, Math.max(Math.ceil(box.height * down), least)),
	];
}

export interface ResizeEdges {
	readonly x: -1 | 0 | 1;
	readonly y: -1 | 0 | 1;
}

export const canResize = (element: SceneElement) =>
	angleOf(element) === 0 &&
	!isLocked(element) &&
	(isBox(element) || isFrame(element) || isLine(element) || element.type === "freedraw");

const isPicture = ({ type }: SceneElement) => type === "image" || type === "freedraw";

function shortestAroundMessages(scene: DrawingScene, node: SceneElement, edges: ResizeEdges) {
	const headerId = sequenceHeaderIdOf(node);
	if (headerId === undefined) return 0;
	const rows: number[] = [];
	let hasSelfMessage = false;
	for (const arrow of scene.elements) {
		if (!isArrow(arrow)) continue;
		const { end, start } = joinedBy(scene, arrow);
		if (start?.id !== node.id && end?.id !== node.id) continue;
		const route = routeOf(arrow);
		if (start?.id === node.id) rows.push(route[0]!.y);
		if (end?.id === node.id) rows.push(route.at(-1)!.y);
		hasSelfMessage ||=
			soleBarOfLoop(scene, arrow) !== undefined ||
			[start, end].every((shape) => shape !== undefined && sequenceHeaderIdOf(shape) === headerId);
	}
	if (!hasSelfMessage) return 0;
	const { height, y } = boxOf(node);
	const reach = edges.y < 0 ? y + height - Math.min(...rows) : Math.max(...rows) - y;
	return Math.min(height, Math.ceil(reach + SIDE_MARGIN - 0.01));
}

/** Drags the given edges by `delta`; the opposite edges stay where they are. */
export function resizeElement(
	scene: DrawingScene,
	id: string,
	edges: ResizeEdges,
	delta: CanvasPoint,
	isShiftHeld: boolean,
): DrawingScene {
	const node = elementById(scene, id);
	if (!node || !canResize(node)) return scene;
	const from = boxOf(node);
	const [narrowest, shortest] = smallestAround(scene, node);
	let width = Math.max(narrowest, from.width + edges.x * delta.x);
	const shortestHere = shortestAroundMessages(scene, node, edges);
	let height = Math.max(shortest, shortestHere, from.height + edges.y * delta.y);
	// Like Excalidraw, a picture keeps its proportions unless Shift is held.
	if (isPicture(node) !== isShiftHeld && from.width > 0 && from.height > 0) {
		const [across, down] = [width / from.width, height / from.height];
		const wanted = edges.x === 0 ? down : edges.y === 0 ? across : Math.max(across, down);
		const scale = Math.max(wanted, shortestHere / from.height);
		width = from.width * scale;
		height = from.height * scale;
	}
	const label = isContainer(node) ? labelOf(scene, id) : undefined;
	const size = label && fittedLabel(scene, node, label, typedText(label), { height, width });
	width = size?.width ?? (width === from.width ? width : Math.round(width));
	height = size?.height ?? (height === from.height ? height : Math.round(height));
	return withBox(
		scene,
		node,
		{
			x: edges.x < 0 ? from.x + from.width - width : from.x,
			y: edges.y < 0 ? from.y + from.height - height : from.y,
			width,
			height,
		},
		label && size ? { ...size.label, typed: typedText(label) } : undefined,
	);
}

/** The text a person edits, or undefined when the element can carry none or its text is locked. */
export function editableText(scene: DrawingScene, id: string): string | undefined {
	const element = elementById(scene, id);
	if (!element || isLocked(element)) return undefined;
	if (isText(element)) return typedText(element);
	if (isFrame(element)) return stringOr(element["name"], "");
	const label = labelOf(scene, id);
	if (label) return isLocked(label) ? undefined : typedText(label);
	return isArrow(element) || isContainer(element) ? "" : undefined;
}

/** The element whose text names a group, or its backmost one when none has text. */
export function namingElement(scene: DrawingScene, group: readonly string[]): string | undefined {
	const members = new Set(group);
	const backToFront = scene.elements.flatMap(({ id }) => (members.has(id) ? [id] : []));
	return backToFront.find((id) => editableText(scene, id)) ?? backToFront[0];
}

function indexAfter(elements: readonly SceneElement[]): string | null {
	const index = elements.at(-1)?.["index"];
	if (typeof index !== "string" || index === "") return elements.length === 0 ? "a0" : null;
	const digit = INDEX_DIGITS.indexOf(index.at(-1)!);
	return digit >= 0 && digit < INDEX_DIGITS.length - 1
		? `${index.slice(0, -1)}${INDEX_DIGITS[digit + 1]}`
		: `${index}V`;
}

export function withAdded(scene: DrawingScene, added: readonly SceneElement[]): DrawingScene {
	const elements = [...scene.elements];
	for (const element of added) elements.push({ ...element, index: indexAfter(elements) });
	return { ...scene, elements };
}

function newElement(id: string, type: string, box: Box, fields: Record<string, unknown>) {
	const seed = fnv1a32(id, "seed");
	return {
		id,
		type,
		...box,
		angle: 0,
		backgroundColor: "transparent",
		boundElements: null,
		fillStyle: "solid",
		frameId: null,
		groupIds: [],
		index: null,
		isDeleted: false,
		link: null,
		locked: false,
		opacity: 100,
		roughness: 1,
		roundness: null,
		seed,
		strokeColor: SKETCHI_DIAGRAM_PALETTE.ink,
		strokeStyle: "solid",
		strokeWidth: 2,
		updated: 1,
		version: 1,
		versionNonce: seed + 1,
		...fields,
	} satisfies SceneElement;
}

function newText(id: string, fontSize: number, fields: Record<string, unknown>) {
	return newElement(
		id,
		"text",
		{ height: 0, width: 0, x: 0, y: 0 },
		{
			autoResize: true,
			containerId: null,
			fontFamily: HANDWRITTEN,
			fontSize,
			lineHeight: NEW_LABEL.lineHeight,
			originalText: "",
			text: "",
			textAlign: "center",
			verticalAlign: "middle",
			...fields,
		},
	);
}

const withListed = (element: SceneElement, id: string, type: string) =>
	boundElementsOf(element).some((bound) => bound.id === id)
		? element
		: changed(element, { boundElements: [...boundElementsOf(element), { id, type }] });

export function takenIds({ elements }: DrawingScene): Set<string> {
	return new Set(elements.flatMap((element) => [element.id, ...groupIdsOf(element)]));
}

export function unusedId(taken: ReadonlySet<string>, base: string): string {
	if (!taken.has(base)) return base;
	let suffix = 2;
	while (taken.has(`${base}-${suffix}`)) suffix += 1;
	return `${base}-${suffix}`;
}

const labelIdFor = (scene: DrawingScene, containerId: string) =>
	unusedId(
		takenIds(scene),
		containerId.startsWith("node:")
			? `label:${containerId.slice("node:".length)}`
			: `${containerId}-label`,
	);

/** Gives a shape that had none a label, sized for no words yet. */
function withBlankLabel(scene: DrawingScene, owner: SceneElement): DrawingScene {
	const { x, y } = middleOfBox(boxOf(owner));
	const label = newText(labelIdFor(scene, owner.id), NEW_LABEL.fontSize, {
		angle: angleOf(owner),
		containerId: owner.id,
		frameId: owner["frameId"] ?? null,
		groupIds: groupIdsOf(owner),
		x,
		y,
	});
	const placed = { ...label, ...labelPlace(owner, boxOf(owner), label, boxOf(label)) };
	const listed = replaced(scene, (element) =>
		element.id === owner.id ? withListed(element, label.id, "text") : element,
	);
	return withAdded(listed, [placed]);
}

function renameContainer(scene: DrawingScene, id: string, text: string): DrawingScene {
	const existing = labelOf(scene, id);
	if (text === "") return existing ? withoutElements(scene, new Set([existing.id])) : scene;
	const labelled = existing ? scene : withBlankLabel(scene, elementById(scene, id)!);
	const [node, label] = [elementById(labelled, id)!, labelOf(labelled, id)!];
	const box = boxOf(node);
	const size = fittedLabel(labelled, node, label, text, box);
	return withBox(
		labelled,
		node,
		{
			x: box.x - (size.width - box.width) / 2,
			y: box.y - (size.height - box.height) / 2,
			width: size.width,
			height: size.height,
		},
		{ ...size.label, typed: text },
	);
}

/** Rewrites a text that no shape holds; its aligned edge stays where it is. */
function reworded(label: SceneElement, text: string, maxWidth: number | undefined): SceneElement {
	const words = maxWidth === undefined ? text : wrappedWords(text, maxWidth, fontSizeOf(label));
	const [size, box] = [textSize(label, words), boxOf(label)];
	const hold = containerIdOf(label) === undefined ? holdAcross(label) : 0.5;
	return changed(label, {
		height: size.height,
		originalText: text,
		text: words,
		width: size.width,
		x: box.x + (box.width - size.width) * hold,
		y: box.y + (box.height - size.height) * (label["verticalAlign"] === "top" ? 0 : 0.5),
	});
}

function besideLabelWidth(route: Route, along: number): number {
	const { endRoom, maxWidth, minWidth } = BESIDE_LABEL;
	return Math.max(minWidth, Math.min(maxWidth, roomAlong(route, along) - endRoom));
}

/** Rewrites a label beside its arrow; the edge nearest the line stays as far from it as it was. */
function rewordedBeside(arrow: SceneElement, label: SceneElement, text: string): SceneElement {
	const route = routeOf(arrow);
	const box = boxOf(label);
	const { along } = nearestOnRoute(route, middleOfBox(box));
	const uncleared = unclearedLabel(arrow, label);
	const words = reworded(uncleared, text, Math.max(besideLabelWidth(route, along), box.width));
	const { height, width } = boxOf(words);
	const middle = anchoredOnRoute(route, anchorOf(arrow, label), { height, width });
	return { ...words, x: middle.x - width / 2, y: middle.y - height / 2 };
}

function renameArrow(scene: DrawingScene, arrow: SceneElement, text: string): DrawingScene {
	const existing = labelOf(scene, arrow.id);
	if (text === "") return existing ? withoutElements(scene, new Set([existing.id])) : scene;
	const route = routeOf(arrow);
	if (existing) {
		const isNative = containerIdOf(existing) !== undefined || route.length < 2;
		const next = isNative
			? reworded(existing, text, Math.max(CONNECTOR_LABEL.nativeWidth, boxOf(existing).width))
			: rewordedBeside(arrow, existing, text);
		const worded = replaced(scene, (element) => (element.id === existing.id ? next : element));
		return withLabelsClear(worded, scene, new Set([arrow.id]));
	}
	const isEdge = arrow.id.startsWith("edge:");
	const loopSide = isEdge ? undefined : selfMessageSide(scene, arrow);
	const isBeside = isEdge || loopSide !== undefined;
	const { point, upright } = loopSide ? { point: loopSide, upright: true } : middleOfRoute(route);
	const groupIds = groupIdsOf(arrow);
	// Excalidraw moves an arrow and a label beside it together only when they share a group.
	const group =
		isBeside && groupIds.length === 0
			? [
					isEdge
						? `branch:${arrow.id.slice("edge:".length)}`
						: `message:${arrow.id.replace(/^arrow:/u, "")}`,
				]
			: groupIds;
	const blank = newText(
		isBeside ? `${arrow.id}:label` : labelIdFor(scene, arrow.id),
		CONNECTOR_LABEL.fontSize,
		{
			autoResize: !isBeside,
			containerId: isBeside ? null : arrow.id,
			frameId: arrow["frameId"] ?? null,
			groupIds: group,
			...point,
			...(isEdge && upright ? { textAlign: "left" } : {}),
		},
	);
	const room = isBeside
		? besideLabelWidth(route, routeLength(route) / 2)
		: CONNECTOR_LABEL.nativeWidth;
	const worded = reworded(blank, text, room);
	const { height, width } = boxOf(worded);
	const middle = loopSide
		? { x: loopSide.x + LOOP_LABEL_GAP + width / 2, y: loopSide.y }
		: isBeside
			? besideRoute(point, upright, { height, width }, 0)
			: point;
	const label = { ...worded, version: 1, x: middle.x - width / 2, y: middle.y - height / 2 };
	const listed = replaced(scene, (element) => {
		if (element.id !== arrow.id) return element;
		const grouped = group === groupIds ? element : changed(element, { groupIds: group });
		return loopSide ? grouped : withListed(grouped, label.id, "text");
	});
	const anchors = new Map(
		loopSide ? [[arrow.id, labelAnchorAt(route, loopSide, boxOf(label))]] : [],
	);
	return withLabelsClear(withAdded(listed, [label]), scene, new Set([arrow.id]), anchors);
}

function renameText(scene: DrawingScene, id: string, text: string): DrawingScene {
	return replaced(scene, (element) => {
		if (element.id !== id) return element;
		if (element["autoResize"] !== false) return reworded(element, text, undefined);
		const width = Math.max(
			boxOf(element).width,
			Math.min(FREE_TEXT_MAX_WIDTH, Math.ceil(estimateTextWidth(text, fontSizeOf(element)))),
		);
		return reworded(element, text, width);
	});
}

export function renameElement(scene: DrawingScene, id: string, typed: string): DrawingScene {
	const element = elementById(scene, id);
	const before = editableText(scene, id);
	if (!element || before === undefined || before === typed) return scene;
	const text = typed.trim() === "" ? "" : typed;
	if (isArrow(element)) return renameArrow(scene, element, text);
	if (isContainer(element)) return renameContainer(scene, id, text);
	if (text === "") return scene;
	if (isFrame(element))
		return replaced(scene, (frame) => (frame.id === id ? changed(frame, { name: text }) : frame));
	return renameText(scene, isText(element) ? id : (labelOf(scene, id)?.id ?? id), text);
}

export interface Created {
	readonly id: string;
	readonly scene: DrawingScene;
}

export function createShape(scene: DrawingScene, shape: NewShape, box: Box): Created {
	const taken = takenIds(scene);
	let name = "shape";
	for (let next = 2; taken.has(`node:${name}`) || taken.has(`label:${name}`); next += 1)
		name = `shape-${next}`;
	const id = `node:${name}`;
	const node = newElement(id, shape, box, {
		roundness: shape === "rectangle" ? { type: 3 } : null,
		strokeColor: commonStroke(scene.elements.filter(isContainer)),
	});
	const placed = renameContainer(withAdded(scene, [node]), id, "New shape");
	const drawn = elementById(placed, id)!;
	// Growing to fit its first label keeps a new shape's corner where it was drawn.
	const back = { x: box.x - boxOf(drawn).x, y: box.y - boxOf(drawn).y };
	return { id, scene: withArrowsFollowing(scene, moveElements(placed, new Set([id]), back)) };
}

/** Adds words that belong to no shape, with their middle at a point. */
export function createText(scene: DrawingScene, words: string, middle: CanvasPoint): Created {
	const id = unusedId(takenIds(scene), "text");
	const text = newText(id, NEW_TEXT_SIZE, { ...middle, textAlign: "left", verticalAlign: "top" });
	const { height, width } = textSize(text, words);
	const placed = {
		...text,
		height,
		originalText: words,
		text: words,
		width,
		x: Math.round(middle.x - width / 2),
		y: Math.round(middle.y - height / 2),
	};
	return { id, scene: withAdded(scene, [placed]) };
}

const canJoin = (element: SceneElement | undefined): element is SceneElement =>
	element !== undefined && isBindable(element);

const shortName = (id: string) => id.replace(/^node:/u, "");

export function createConnector(
	scene: DrawingScene,
	sourceId: string,
	targetId: string,
): Created | undefined {
	const [source, target] = [elementById(scene, sourceId), elementById(scene, targetId)];
	if (!canJoin(source) || !canJoin(target) || source.id === target.id) return undefined;
	const id = unusedId(takenIds(scene), `edge:${shortName(source.id)}-${shortName(target.id)}`);
	const arrows = scene.elements.filter(isArrow);
	const isMindmap =
		arrows.length > 0 &&
		arrows.every((arrow) => isSketchiMade(arrow) && (arrow["endArrowhead"] ?? null) === null);
	const [from, to] = [middleOfBox(boxOf(source)), middleOfBox(boxOf(target))];
	const drawn = newElement(
		id,
		"arrow",
		{ ...from, height: 0, width: 0 },
		{
			elbowed: false,
			endArrowhead: isMindmap ? null : "arrow",
			endBinding: null,
			lastCommittedPoint: null,
			...routeFields(
				isMindmap ? [from, middleOfBox(unionOf([boxOf(source), boxOf(target)])!), to] : [from, to],
			),
			roundness: isMindmap ? { type: 2 } : null,
			startArrowhead: null,
			startBinding: null,
			strokeColor: isMindmap
				? stringOr(source["strokeColor"], commonStroke(arrows))
				: commonStroke(arrows.length > 0 ? arrows : scene.elements.filter(isContainer)),
		},
	);
	const arrow = { ...drawnBetween(scene, drawn, { end: target, start: source }), version: 1 };
	return {
		id,
		scene: withArrowListed(withAdded(scene, [arrow]), id, new Set([sourceId, targetId])),
	};
}

export function reconnect(
	scene: DrawingScene,
	arrowId: string,
	end: ArrowEnd,
	shapeId: string,
): DrawingScene {
	const [arrow, shape] = [elementById(scene, arrowId), elementById(scene, shapeId)];
	if (!arrow || !isArrow(arrow) || !canJoin(shape)) return scene;
	const old = bindingOf(arrow, end);
	const joins = { ...joinedBy(scene, arrow), [end]: shape };
	const other = end === "start" ? joins.end : joins.start;
	if (old?.elementId === shapeId || other?.id === shapeId) return scene;
	const binding = { ...old, elementId: shapeId };
	const held = { ...arrow, [`${end}Binding`]: binding };
	const redrawn = drawnBetween(scene, held, joins);
	const next = replaced(scene, (element) => (element.id === arrowId ? redrawn : element));
	const ends = new Set([joins.start, joins.end].flatMap((joined) => (joined ? [joined.id] : [])));
	const placed = withLabelsOnArrows(
		withArrowListed(next, arrowId, ends),
		new Map([[arrowId, arrow]]),
	);
	return withLabelsClear(placed, scene, new Set([arrowId]));
}

/** Moves an arrow's loose end; its other end and its bends stay. */
export function moveArrowEnd(
	scene: DrawingScene,
	arrowId: string,
	end: ArrowEnd,
	to: CanvasPoint,
): DrawingScene {
	const arrow = elementById(scene, arrowId);
	const route = arrow ? routeOf(arrow) : [];
	if (!arrow || route.length < 2) return scene;
	const last = end === "start" ? 0 : route.length - 1;
	const points = route.map((point, index) => (index === last ? to : point));
	const loose = changed(arrow, routeFields(points));
	const moved = isRouted(arrow) ? drawnBetween(scene, loose, joinedBy(scene, arrow)) : loose;
	const next = replaced(scene, (element) => (element.id === arrowId ? moved : element));
	const placed = withLabelsOnArrows(next, new Map([[arrowId, arrow]]));
	return withLabelsClear(placed, scene, new Set([arrowId]));
}

/** Takes elements out and lets go of every reference to them. */
export function withoutElements(scene: DrawingScene, gone: ReadonlySet<string>): DrawingScene {
	const kept = scene.elements.filter(({ id }) => !gone.has(id));
	if (kept.length === scene.elements.length) return scene;
	return {
		...scene,
		elements: kept.map((element) => {
			const fields: Record<string, unknown> = {};
			const bound = boundElementsOf(element);
			if (bound.some(({ id }) => gone.has(id)))
				fields["boundElements"] = bound.filter(({ id }) => !gone.has(id));
			for (const end of ARROW_ENDS) {
				const binding: Binding | undefined = bindingOf(element, end);
				if (binding && gone.has(binding.elementId)) fields[`${end}Binding`] = null;
			}
			for (const key of ["containerId", "frameId"] as const) {
				const id = element[key];
				if (typeof id === "string" && gone.has(id)) fields[key] = null;
			}
			return Object.keys(fields).length > 0 ? changed(element, fields) : element;
		}),
	};
}

/** Everything unlocked that deleting these takes with it: frame members, connectors, labels and rings. */
export function deletedWith(
	scene: DrawingScene,
	selected: ReadonlySet<string>,
): ReadonlySet<string> {
	const ids = editedWith(scene, selected);
	const attached = scene.elements.flatMap((element) =>
		isArrow(element) &&
		ARROW_ENDS.some((end) => {
			const binding = bindingOf(element, end);
			return binding !== undefined && ids.has(binding.elementId);
		})
			? [element.id]
			: [],
	);
	const gone = editedWith(scene, new Set([...ids, ...attached]));
	const rings = ringedEnds(scene, gone).map(({ ring }) => ring.id);
	return editedWith(scene, new Set([...gone, ...rings]));
}

export const deleteElements = (scene: DrawingScene, selected: ReadonlySet<string>) =>
	withArrowsFollowing(scene, withoutElements(scene, deletedWith(scene, selected)));
