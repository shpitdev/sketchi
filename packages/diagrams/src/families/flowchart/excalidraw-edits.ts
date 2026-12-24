import { Array, Record, Schema, String } from "effect";
import { convertSceneToExcalidraw, type ExcalidrawElement } from "@sketchi/drawing/excalidraw";
import { slug, uniqueId } from "../../ids";
import { diagramGroupMembership, groupsAround } from "./document/component-checks";
import { flowchartDiagramFromSpec } from "./document/diagram-from-document";
import {
	FlowchartDocumentSchema,
	flowchartNodeLabel,
	type FlowchartDocument,
	type FlowchartDocumentEdge,
} from "./document/document-schemas";
import { flowchartEdgeId } from "./document/edge-pairs";
import { resolveFlowchartReference } from "./document/references";
import { type FlowchartEdit } from "./edits";
import { renderFlowchartDiagram } from "./render";

export const StoredFlowchartDocumentSchema = Schema.Struct({
	type: Schema.Literal("flowchart"),
	spec: FlowchartDocumentSchema,
});

export interface FlowchartExcalidrawEdits {
	readonly edits: readonly FlowchartEdit[];
	readonly unrecognizedElements: readonly ExcalidrawElement[];
}

type NodeChanges = NonNullable<Extract<FlowchartEdit, { op: "set" }>["nodes"]>;

type EdgeEnds = readonly [source: string, target: string];

const isElementBinding = Schema.is(Schema.Struct({ elementId: Schema.NonEmptyString }));

function arrowEnds(arrow: ExcalidrawElement | undefined): EdgeEnds | undefined {
	if (arrow?.type !== "arrow") return undefined;
	const start = arrow["startBinding"];
	const end = arrow["endBinding"];
	return isElementBinding(start) && isElementBinding(end) && start.elementId !== end.elementId
		? [start.elementId, end.elementId]
		: undefined;
}

function isUnbound(binding: unknown): boolean {
	return binding === null || binding === undefined;
}

function labelText(element: ExcalidrawElement | undefined): string | undefined {
	if (element?.type !== "text") return undefined;
	const original = element["originalText"];
	const text = typeof original === "string" ? original : element["text"];
	return typeof text === "string" ? String.trim(text) : undefined;
}

const ElementBounds = Schema.Struct({
	x: Schema.Finite,
	y: Schema.Finite,
	width: Schema.Finite.check(Schema.isGreaterThan(0)),
	height: Schema.Finite.check(Schema.isGreaterThan(0)),
});
interface ElementBounds extends Schema.Schema.Type<typeof ElementBounds> {}
const hasBounds = Schema.is(ElementBounds);
const DRAG_TOLERANCE = 1;

function laneAtCenter(
	shape: ExcalidrawElement,
	lanes: readonly { readonly id: string; readonly box: ElementBounds }[],
): string | undefined {
	if (!hasBounds(shape)) return undefined;
	const x = shape.x + shape.width / 2;
	const y = shape.y + shape.height / 2;
	const hits = new Set<string>();
	for (const lane of lanes) {
		const band = lane.box;
		if (x > band.x && x < band.x + band.width && y > band.y && y < band.y + band.height)
			hits.add(lane.id);
	}
	return hits.size === 1 ? hits.values().next().value : undefined;
}

function labeledEdge([source, target]: EdgeEnds, label: string | undefined): FlowchartDocumentEdge {
	return label ? [source, target, label] : [source, target];
}

const isGroupList = Schema.is(Schema.Array(Schema.String));
const isNodeIconData = Schema.is(Schema.Struct({ sketchiNodeIcon: Schema.NonEmptyString }));
const isGroupIconData = Schema.is(Schema.Struct({ sketchiGroupIcon: Schema.NonEmptyString }));

function hasShapeOwner(
	element: ExcalidrawElement,
	suffix: RegExp,
	matchesOwner: (id: string) => boolean,
): boolean {
	const groups = element["groupIds"];
	return (
		isGroupList(groups) &&
		Array.some(groups, (group) => {
			const owner = String.replace(group, suffix, "");
			return owner !== group && matchesOwner(owner);
		})
	);
}

function isRenderedIcon(element: ExcalidrawElement, owners: ReadonlySet<string>): boolean {
	const data = element["customData"];
	const groupIcon = isGroupIconData(data);
	if (!groupIcon && !isNodeIconData(data)) return false;
	const matchesOwner = (owner: string) => {
		if (!owners.has(owner)) return false;
		const base = `${String.replace(owner, /[^\w-]/gu, "-")}-icon`;
		return (
			element.id === base ||
			(String.startsWith(element.id, base) &&
				/^(?:-\d+){1,2}$/u.test(String.slice(element.id, base.length)))
		);
	};
	const frame = element["frameId"];
	if (groupIcon && typeof frame === "string" && matchesOwner(frame)) return true;
	return hasShapeOwner(element, /:(?:logo|shape)$/u, matchesOwner);
}

export function flowchartEditsFromExcalidraw(
	document: FlowchartDocument,
	elements: readonly ExcalidrawElement[],
	originalElements?: readonly ExcalidrawElement[],
): FlowchartExcalidrawEdits {
	const diagram = flowchartDiagramFromSpec(document);
	const scene = renderFlowchartDiagram(diagram);
	const byElementId = (items: readonly ExcalidrawElement[]) =>
		new Map(Array.map(items, (element) => [element.id, element]));
	const baseline = byElementId(convertSceneToExcalidraw(scene).elements);
	const originalPositions = originalElements ? byElementId(originalElements) : baseline;
	const live = Array.filter(elements, (element) => element["isDeleted"] !== true);
	const byId = byElementId(live);
	const stepLabels = new Set(Array.map(diagram.nodes, ({ id }) => `label:${id}`));
	const oldArrows = new Map(Array.map(diagram.edges, (edge) => [`edge:${edge.id}`, edge]));
	const arrowLabels = new Set(Array.map(diagram.edges, ({ id }) => `edge:${id}:label`));
	const liveIconOwners = new Set(
		Array.flatMap(scene.elements, (element) =>
			(element.type === "node" || element.type === "frame") && byId.has(element.id)
				? [element.id]
				: [],
		),
	);
	const isChartDecoration = (element: ExcalidrawElement) => {
		const original = baseline.get(element.id);
		if (!original) return isRenderedIcon(element, liveIconOwners);
		return !hasShapeOwner(
			original,
			/:(?:shape|described)$/u,
			(id) => String.startsWith(id, "node:") && baseline.has(id) && !byId.has(id),
		);
	};
	const claimed = new Set(
		Array.filter(
			live,
			(element) =>
				!stepLabels.has(element.id) &&
				!arrowLabels.has(element.id) &&
				!oldArrows.has(element.id) &&
				isChartDecoration(element),
		),
	);
	const boundLabels = new Map<string, ExcalidrawElement>();
	for (const element of live) {
		const container = element["containerId"];
		if (element.type === "text" && typeof container === "string")
			boundLabels.set(container, element);
	}
	const readLabel = (id: string, owner: string, originallyLoose: boolean) => {
		const original = byId.get(id);
		const originalBinding = original?.["containerId"];
		const label =
			original?.type === "text" && originalBinding === owner
				? original
				: (boundLabels.get(owner) ??
					(originallyLoose && isUnbound(originalBinding) ? original : undefined));
		if (label?.type === "text") claimed.add(label);
		return labelText(label);
	};
	// The renderer wraps notes, so a rewrap alone is not an edit.
	const unwrapped = (text: string | undefined) =>
		text === undefined ? undefined : String.replace(text, /\s+/gu, " ");
	const readNote = (stepId: string, stored: string | undefined) => {
		const noteId = `description:${stepId}`;
		const original = baseline.get(noteId);
		if (!original) return undefined;
		const text = labelText(byId.get(noteId));
		if (!text) return null;
		const changed =
			unwrapped(text) !== unwrapped(labelText(original)) && unwrapped(text) !== unwrapped(stored);
		return changed ? text : undefined;
	};

	const laneIds = new Map(Array.map(diagram.lanes ?? [], ({ id }) => [encodeURIComponent(id), id]));
	const lanes = Array.flatMap(scene.elements, (element) => {
		if (element.type !== "node" || element.rendererRole !== "swimlane") return [];
		const encoded = String.split(element.id, /[:@]/u)[1];
		const id = encoded === undefined ? undefined : laneIds.get(encoded);
		const box = byId.get(element.id);
		return id && hasBounds(box) ? [{ id, box }] : [];
	});
	const nodes = new Map<string, NodeChanges[string]>();
	const existingSteps = new Map<string, string>();
	for (const node of diagram.nodes) {
		const shape = byId.get(`node:${node.id}`);
		const labelId = `label:${node.id}`;
		if (!shape) {
			nodes.set(node.id, null);
			continue;
		}
		existingSteps.set(shape.id, node.id);
		const text = readLabel(labelId, shape.id, false);
		const label =
			text && text !== labelText(baseline.get(labelId)) && text !== node.label ? text : undefined;
		const note = readNote(node.id, node.description);
		const lane = laneAtCenter(shape, lanes);
		const changedLane = lane !== undefined && lane !== node.lane;
		const original = originalPositions.get(shape.id);
		const position =
			hasBounds(shape) &&
			(changedLane ||
				(hasBounds(original) &&
					Math.max(Math.abs(shape.x - original.x), Math.abs(shape.y - original.y)) >
						DRAG_TOLERANCE))
				? { x: shape.x, y: shape.y }
				: undefined;
		if (label !== undefined || note !== undefined || changedLane || position !== undefined)
			nodes.set(node.id, {
				...(label === undefined ? {} : { label }),
				...(note === undefined ? {} : { note }),
				...(changedLane ? { lane } : {}),
				...(position === undefined ? {} : { position }),
			});
	}

	const membership = diagramGroupMembership(diagram);
	const groupsWithSteps = new Set(
		Array.flatMap([...existingSteps.values()], (step) => groupsAround(step, membership)),
	);
	const existingEnds = new Map(existingSteps);
	if (document.depicts === "components")
		for (const group of groupsWithSteps)
			if (byId.has(`group:${group}`)) existingEnds.set(`group:${group}`, group);
	const arrows = Array.flatMap(live, (arrow) => {
		const old = oldArrows.get(arrow.id);
		const ends = old || !baseline.has(arrow.id) ? arrowEnds(arrow) : undefined;
		if (!ends) return [];
		const unchanged =
			old?.source === existingEnds.get(ends[0]) && old?.target === existingEnds.get(ends[1]);
		return [{ arrow, ends, old, unchanged: old !== undefined && unchanged }];
	});
	const declared = Array.map(
		Record.toEntries(document.nodes),
		([id, node]) => [id, flowchartNodeLabel(node)] as const,
	);
	const used = new Set([
		...Record.keys(document.nodes),
		...Record.keys(document.groups ?? {}),
		...Record.keys(document.lanes ?? {}),
	]);
	const drawnEnds = new Map(existingEnds);
	for (const {
		ends: [source, target],
	} of arrows) {
		const candidate = existingEnds.has(source)
			? target
			: existingEnds.has(target)
				? source
				: undefined;
		if (candidate === undefined || drawnEnds.has(candidate) || baseline.has(candidate)) continue;
		const shape = byId.get(candidate);
		if (!shape || !["rectangle", "ellipse", "diamond"].includes(shape.type)) continue;
		const text = boundLabels.get(candidate);
		const label = labelText(text);
		const lane = laneAtCenter(shape, lanes);
		if (!text || !label || (laneIds.size > 0 && lane === undefined)) continue;
		const id = uniqueId(`step-${slug(shape.id) || "new"}`, {
			add: (id) => used.add(id),
			has: (id) => used.has(id) || resolveFlowchartReference(id, declared) !== undefined,
		});
		drawnEnds.set(candidate, id);
		claimed.add(shape);
		claimed.add(text);
		nodes.set(id, {
			label,
			...(lane === undefined ? {} : { lane }),
			...(shape.type !== "diamond"
				? {}
				: document.depicts === "components"
					? { requestedShape: "diamond" }
					: { shape: "diamond" }),
		});
	}
	const desired = new Map<
		string,
		{ readonly ends: EdgeEnds; readonly label: string | undefined }
	>();
	// Prefer the original arrow over a duplicate bound to the same pair.
	const unchanged = Array.filter(arrows, (edge) => edge.unchanged);
	const changed = Array.filter(arrows, (edge) => !edge.unchanged);
	for (const {
		arrow,
		ends: [start, end],
		old,
	} of [...unchanged, ...changed]) {
		const source = drawnEnds.get(start);
		const target = drawnEnds.get(end);
		if (source === undefined || target === undefined) continue;
		const pair = flowchartEdgeId(source, target);
		if (desired.has(pair)) continue;
		claimed.add(arrow);
		const labelId = `${arrow.id}:label`;
		const original = baseline.get(labelId);
		const text = readLabel(
			labelId,
			arrow.id,
			original?.type === "text" && isUnbound(original["containerId"]),
		);
		const label = old && text === labelText(original) ? old.label : text || undefined;
		desired.set(pair, { ends: [source, target], label });
	}

	const disconnect: EdgeEnds[] = [];
	for (const edge of diagram.edges) {
		const target = desired.get(edge.id);
		if (!target) disconnect.push([edge.source, edge.target]);
		else if (edge.label === target.label) desired.delete(edge.id);
	}

	const edits: FlowchartEdit[] = [];
	// Remove old incident pairs before deleting a step so the editor cannot synthesize a bridge.
	if (disconnect.length > 0) edits.push({ op: "disconnect", edges: disconnect });
	if (nodes.size > 0) edits.push({ op: "set", nodes: Record.fromEntries(nodes) });
	if (desired.size > 0)
		edits.push({
			op: "connect",
			edges: Array.map([...desired.values()], ({ ends, label }) => labeledEdge(ends, label)),
		});
	return { edits, unrecognizedElements: Array.filter(live, (element) => !claimed.has(element)) };
}
