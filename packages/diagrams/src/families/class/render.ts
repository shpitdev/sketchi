import { Result } from "effect";
import {
	type CanvasArrowhead,
	type CanvasStrokeStyle,
	routingQualityFindings,
	routingQualityScale,
	segmentsFromPoints,
	type CanvasConnectorElement as ArrowSceneElement,
	type CanvasShapeElement as NodeSceneElement,
	type CanvasElement as SceneElement,
	type CanvasTextElement as TextSceneElement,
	type CanvasSpec,
} from "@sketchi/drawing";
import {
	type ClassDiagram,
	type ClassRelationship,
	type ClassRelationshipKind,
	hasClassEnds,
} from "./document/class-schemas";
import { type GraphInput } from "../../graph/graph-input";
import { arrowCrossings, arrowDetour } from "../../graph/layout-defects";
import { renderGraphDiagram } from "../../graph/render-graph/render-graph";
import {
	type ClassBox,
	MEMBER_FONT_SIZE,
	MEMBER_ROW,
	NAME_FONT_SIZE,
	NAME_LINE,
	measureClassBox,
	type PlacedClassBox,
} from "./layout/class-boxes";
import {
	CANVAS_PADDING,
	type PlacedLabelText,
	layoutClassDiagram,
} from "./layout/class-diagram-layout";
import { classLayoutBoxes, classLayoutLinks } from "./layout/class-graph";
import { LABEL_ROOM_PREFIX, labelRooms } from "./layout/label-rooms";
import { type ClassPlacement, placeClasses } from "./layout/place-classes";
import { type ClassPlacementOptions } from "./layout/placement-options";
import { CLASS_END_RUN } from "./layout/placement-spacing";
import {
	LABEL_FONT_SIZE,
	type PlacedLabel,
	type RelationshipRoute,
	placeRelationshipLabels,
} from "./layout/relationship-labels";

/** Past this, a layout's export reads poorly; a candidate pays for any excess. */
const READABLE_ASPECT = 2.5;
const NAME_FILL = "#efe6ec";
const KEYWORD_COLOR = "#6a4e5c";
/** The PNG export's padding per side, in place of the scene's. */
const EXPORT_PADDING = 20;
/**
 * An export longer than this for its breadth reads too wide or too tall: a
 * placement within it that routes no worse takes its place.
 */
const LONG_EXPORT = 2.4;
/**
 * A placement keeping room for labels that reads longer than that may still
 * take over, when it reads at most this much longer than the one it replaces.
 */
const LABEL_ROOM_STRETCH = 1.05;

/** Each kind's line: dashed or solid, and the heads at its `from` and `to` ends. */
const LINE_STYLES: Readonly<
	Record<
		ClassRelationshipKind,
		{
			readonly stroke: CanvasStrokeStyle;
			readonly from: CanvasArrowhead;
			readonly to: CanvasArrowhead;
		}
	>
> = {
	inheritance: { stroke: "solid", from: null, to: "triangle_outline" },
	realization: { stroke: "dashed", from: null, to: "triangle_outline" },
	composition: { stroke: "solid", from: "diamond", to: null },
	aggregation: { stroke: "solid", from: "diamond_outline", to: null },
	association: { stroke: "solid", from: null, to: null },
	dependency: { stroke: "dashed", from: null, to: "arrow" },
};

/** The heads a relationship draws: a navigable association, composition or aggregation adds an open arrow at `to`. */
export function classRelationshipHeads(
	relationship: Pick<ClassRelationship, "kind" | "navigable">,
): {
	readonly from: CanvasArrowhead;
	readonly to: CanvasArrowhead;
	readonly stroke: CanvasStrokeStyle;
} {
	const style = LINE_STYLES[relationship.kind];
	return relationship.navigable && hasClassEnds(relationship.kind)
		? { ...style, to: "arrow" }
		: style;
}

/** Route one placement's relationships between their pinned ends. */
function routedScene(
	diagram: ClassDiagram,
	boxes: ReadonlyMap<string, ClassBox>,
	placement: ClassPlacement,
): CanvasSpec {
	const rooms = labelRooms(diagram, placement);
	const graph = {
		nodes: [
			...diagram.classes.map((node) => ({
				id: node.id,
				label: boxes.get(node.id)!.name,
				kind: "class",
				shape: "rectangle" as const,
			})),
			...[...rooms.keys()].map((id) => ({
				id,
				label: "·",
				kind: "class",
				shape: "rectangle" as const,
			})),
		],
		// Lines between neighboring rows route first, so a line spanning rows sees them and
		// keeps to its own corridor instead of cutting across them through another gap.
		edges: diagram.relationships
			.map((relationship) => ({
				id: relationship.id,
				source: relationship.from.trim(),
				target: relationship.to.trim(),
			}))
			.map((edge, index) => ({
				edge,
				index,
				span: Math.abs(
					(placement.rows.get(edge.source) ?? 0) - (placement.rows.get(edge.target) ?? 0),
				),
			}))
			.sort((a, b) => Math.min(a.span, 2) - Math.min(b.span, 2) || a.index - b.index)
			.map(({ edge }) => edge),
		layout: { direction: "TB", edgeRouting: "orthogonal" },
	} satisfies GraphInput;
	return renderGraphDiagram(graph, diagram, {
		placement: new Map([...placement.boxes, ...rooms]),
		anchors: placement.anchors,
		endRun: CLASS_END_RUN,
	});
}

/**
 * Placements to try, each routed in full: wholes above their parts, the rows
 * that ignore it, the same aiming nearer square, and one that keeps related
 * classes side by side. Larger models try the first two.
 */
const PLACEMENTS: readonly ClassPlacementOptions[] = [
	{ wholeBelow: 1.5 },
	{},
	{ aspect: 1.1 },
	{ between: 1 },
];
/**
 * Tried only while the best placement's export reads too long: whole
 * hierarchies may step down a row, so one stands beside another's subclasses
 * instead of beside it.
 */
const SQUARER: ClassPlacementOptions = { aspect: 1.1, hierarchies: true };
const LARGE_MODEL = 20;
const PLACEMENT_MARGIN = 0.75;

/** What a routed placement draws that trips a reader. */
interface RoutedCounts {
	readonly crossings: number;
	/** Reader-scale findings at the scene's export size. */
	readonly findings: number;
	/** How far lines run past their way between ends, summed (detour). */
	readonly detours: number;
	readonly hugging: number;
}

function routedCounts(scene: CanvasSpec): RoutedCounts {
	const arrows = sceneArrows(scene);
	return {
		crossings: arrowCrossings(arrows),
		findings: routingQualityFindings(
			arrows.map((arrow) => ({
				id: arrow.id,
				points: arrow.points,
				sourceId: arrow.sourceNodeId,
				targetId: arrow.targetNodeId,
			})),
			routingQualityScale({ width: scene.width, height: scene.height }),
		).length,
		detours: arrows.reduce((sum, arrow) => sum + arrowDetour(arrow, CLASS_END_RUN), 0),
		hugging: huggingRuns(arrows),
	};
}

/** Crossings plus reader-scale findings at the scene's export size, any too-long side, and detours. */
function routedCost(scene: CanvasSpec, counts: RoutedCounts): number {
	const aspect = Math.max(scene.width / scene.height, scene.height / scene.width);
	return (
		counts.crossings +
		counts.findings +
		(aspect > READABLE_ASPECT ? 4 * (aspect - READABLE_ASPECT) : 0) +
		counts.detours +
		HUGGING * counts.hugging
	);
}

/** Width over height, either way up, of the scene as the PNG export pads it. */
function exportAspect(scene: CanvasSpec): number {
	const [width, height] = [scene.width, scene.height].map(
		(side) => side - 2 * CANVAS_PADDING + 2 * EXPORT_PADDING,
	) as [number, number];
	return Math.max(width / height, height / width);
}

/** Two lines running side by side this close read as one. */
const HUGGING_CLEARANCE = 10;
/** A pair that hugs costs more than a crossing: a reader cannot follow either line. */
const HUGGING = 3;

/** Pairs of runs of different lines, parallel, overlapping and nearer than the clearance. */
function huggingRuns(arrows: readonly ArrowSceneElement[]): number {
	const runs = arrows.flatMap((arrow) =>
		segmentsFromPoints(arrow.points).map((segment) => ({ arrow: arrow.id, segment })),
	);
	let pairs = 0;
	for (const [index, left] of runs.entries())
		for (const right of runs.slice(index + 1))
			if (
				right.arrow !== left.arrow &&
				right.segment.orientation === left.segment.orientation &&
				Math.abs(right.segment.staticCoordinate - left.segment.staticCoordinate) <
					HUGGING_CLEARANCE &&
				Math.min(right.segment.max, left.segment.max) >
					Math.max(right.segment.min, left.segment.min)
			)
				pairs += 1;
	return pairs;
}

/** A routed scene's class boxes, without the room it held for labels. */
function classBoxes(scene: CanvasSpec): NodeSceneElement[] {
	return scene.elements.filter(
		(element): element is NodeSceneElement =>
			element.type === "node" && !element.nodeId.startsWith(LABEL_ROOM_PREFIX),
	);
}

/** Route each distinct candidate placement, keep the one that reads best, and place its labels. */
function bestScene(
	diagram: ClassDiagram,
	boxes: ReadonlyMap<string, ClassBox>,
): { readonly scene: CanvasSpec; readonly labels: readonly PlacedLabel[] } {
	const links = classLayoutLinks(diagram);
	const layoutBoxes = classLayoutBoxes(diagram, boxes);
	const options = diagram.classes.length > LARGE_MODEL ? PLACEMENTS.slice(0, 2) : PLACEMENTS;
	const tried = new Set<string>();
	type Routed = { cost: number; counts: RoutedCounts; scene: CanvasSpec };
	let best: Routed | undefined;
	const long = ({ scene }: Routed) => exportAspect(scene) > LONG_EXPORT;
	const longSide = ({ scene }: Routed) => Math.max(scene.width, scene.height);
	// Where the best export reads too long, one within the aspect takes its place
	// when it draws no more of anything a reader trips on, and no longer a side, so
	// no text shrinks to fit.
	const squarer = (candidate: Routed, current: Routed) =>
		long(current) &&
		!long(candidate) &&
		longSide(candidate) <= longSide(current) &&
		(Object.keys(candidate.counts) as (keyof RoutedCounts)[]).every(
			(key) => candidate.counts[key] <= current.counts[key],
		);
	for (const option of [...options, SQUARER]) {
		if (option === SQUARER && (options !== PLACEMENTS || !long(best!))) break;
		const placement = placeClasses(layoutBoxes, links, option);
		const key = JSON.stringify([...placement.boxes, ...placement.anchors]);
		if (tried.has(key)) continue;
		tried.add(key);
		const scene = routedScene(diagram, boxes, placement);
		const counts = routedCounts(scene);
		const routed = { cost: routedCost(scene, counts), counts, scene };
		// Another placement must beat the default rows clearly, not by a fraction; the
		// squarer one only reading within the aspect.
		if (
			!best ||
			(option !== SQUARER && routed.cost < best.cost - PLACEMENT_MARGIN) ||
			squarer(routed, best)
		)
			best = routed;
		if (routed.cost === 0 && !long(best)) break;
	}
	// While a label stands clearly its own line's nowhere, the placements run again
	// keeping room for labels; one takes its place when it leaves fewer such labels,
	// draws no more crossings, detours or hugging runs, reads hardly longer, and draws
	// no more crossings and findings together than one more for each label it clears:
	// a label read as another line's misleads a reader more than a jog does.
	const labelled = (routed: Routed) => ({
		...routed,
		labels: placeRelationshipLabels(
			diagram,
			relationshipRoutes(sceneArrows(routed.scene)),
			classBoxes(routed.scene),
		),
	});
	let chosen = labelled(best!);
	for (const option of options) {
		if (chosen.labels.unclear === 0) break;
		const placement = placeClasses(layoutBoxes, links, { ...option, labelRoom: true });
		const key = JSON.stringify([...placement.boxes, ...placement.anchors]);
		if (tried.has(key)) continue;
		tried.add(key);
		const scene = routedScene(diagram, boxes, placement);
		const counts = routedCounts(scene);
		const routed = labelled({ cost: routedCost(scene, counts), counts, scene });
		const was = chosen.counts;
		if (
			routed.labels.unclear < chosen.labels.unclear &&
			(!long(routed) || exportAspect(scene) <= LABEL_ROOM_STRETCH * exportAspect(chosen.scene)) &&
			counts.crossings <= was.crossings &&
			counts.crossings + counts.findings <=
				was.crossings + was.findings + chosen.labels.unclear - routed.labels.unclear &&
			counts.detours <= was.detours &&
			counts.hugging <= was.hugging
		)
			chosen = routed;
	}
	return { scene: chosen.scene, labels: chosen.labels.labels };
}

function sceneArrows(scene: CanvasSpec): ArrowSceneElement[] {
	return scene.elements.filter((e): e is ArrowSceneElement => e.type === "arrow");
}

function relationshipRoutes(arrows: readonly ArrowSceneElement[]): RelationshipRoute[] {
	return arrows.map((arrow) => ({
		id: arrow.edgeId,
		points: arrow.points,
		fromClass: arrow.sourceNodeId,
		toClass: arrow.targetNodeId,
	}));
}

/** A class's elements: its outline, its name band, its methods compartment and their texts. */
function boxElements(
	box: ClassBox,
	placed: PlacedClassBox,
	diagram: ClassDiagram,
): { readonly nodes: NodeSceneElement[]; readonly texts: TextSceneElement[] } {
	const { id } = box.node;
	const groupIds = [`class:${id}`];
	const shape = (
		suffix: string,
		kind: string,
		y: number,
		tall: number,
		fill?: string,
	): NodeSceneElement => ({
		type: "node",
		id: `node:${id}${suffix}`,
		nodeId: `${id}${suffix}`,
		kind,
		rendererRole: "class-box",
		shape: "rectangle",
		x: placed.x,
		y,
		width: placed.width,
		height: tall,
		label: box.name,
		...(fill ? { fillColor: fill, fillStyle: "solid" as const } : {}),
		groupIds,
	});
	const outline = shape("", "class", placed.y, placed.height, diagram.style.backgroundColor);
	const band = shape(":name", "class-name", placed.y, placed.nameBandHeight, NAME_FILL);
	const methods = shape(":methods", "class-methods", placed.methodsTop, placed.methodsHeight);
	const texts: TextSceneElement[] = [
		{
			type: "text",
			id: `label:${id}:name`,
			containerId: band.id,
			x: placed.name.x,
			y: placed.name.y,
			text: box.heading,
			fontSize: NAME_FONT_SIZE,
			lineHeight: NAME_LINE / NAME_FONT_SIZE,
			maxWidth: placed.name.maxWidth,
			...(box.heading !== box.name ? { textColor: KEYWORD_COLOR } : {}),
			groupIds,
		},
	];
	for (const [suffix, spot] of [
		["attributes", placed.attributesText],
		["methods", placed.methodsText],
	] as const) {
		if (spot === undefined) continue;
		texts.push({
			type: "text",
			id: `text:${id}:${suffix}`,
			x: spot.x,
			y: spot.y,
			text: spot.text,
			fontSize: MEMBER_FONT_SIZE,
			lineHeight: MEMBER_ROW / MEMBER_FONT_SIZE,
			maxWidth: spot.width,
			textAlign: "left",
			groupIds,
		});
	}
	return { nodes: [outline, band, methods], texts };
}

function labelElements(labels: readonly PlacedLabelText[]): TextSceneElement[] {
	return labels.map(({ id, text, x, y, maxWidth, groupId }) => ({
		type: "text",
		id,
		x,
		y,
		text,
		fontSize: LABEL_FONT_SIZE,
		maxWidth,
		...(groupId ? { groupIds: [groupId] } : {}),
	}));
}

/**
 * Render a UML class diagram: each class a box of three compartments (its
 * name under any keyword, its attributes, its methods), superclasses and
 * interfaces above the classes that extend or implement them, and each
 * relationship an orthogonal line with its kind's heads and dashes, its
 * multiplicities and roles beside its ends.
 */
export function renderClassDiagram(diagram: ClassDiagram): Result.Result<CanvasSpec> {
	const boxes = new Map(diagram.classes.map((node) => [node.id, measureClassBox(node)]));
	const { scene, labels } = bestScene(diagram, boxes);
	const arrows = sceneArrows(scene);
	const layout = layoutClassDiagram(
		diagram.classes.map((node) => node.id),
		boxes,
		new Map(classBoxes(scene).map((element) => [element.nodeId, element])),
		relationshipRoutes(arrows),
		labels,
	);
	const drawn = diagram.classes.map((node, index) =>
		boxElements(boxes.get(node.id)!, layout.boxes[index]!, diagram),
	);
	const relationships = new Map(
		diagram.relationships.map((relationship) => [relationship.id, relationship]),
	);
	const routed = arrows.map((element, index): ArrowSceneElement => {
		const heads = classRelationshipHeads(relationships.get(element.edgeId)!);
		return {
			...element,
			points: layout.routes[index] as typeof element.points,
			startArrowhead: heads.from,
			endArrowhead: heads.to,
			...(heads.stroke === "dashed" ? { strokeStyle: "dashed" as const } : {}),
		};
	});
	const elements: SceneElement[] = [
		...drawn.flatMap((box) => [...box.nodes, ...box.texts]),
		...routed,
		...labelElements(layout.labels),
	];
	return Result.succeed({
		...scene,
		width: layout.width,
		height: layout.height,
		elements,
		zOrder: elements.map((element) => element.id),
	});
}

/** A class box's outline, name band or methods compartment keeps its role while it is still a plain rectangle. */
export function isStructurallyValidClassBox(element: {
	readonly icon?: unknown;
	readonly id: string;
	readonly nodeId: string;
	readonly shape: string;
}): boolean {
	return (
		element.shape === "rectangle" &&
		element.icon === undefined &&
		element.id === `node:${element.nodeId}`
	);
}
