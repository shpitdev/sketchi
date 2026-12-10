import { Array, Record, Schema, String } from "effect";
import { convertSceneToExcalidraw, type ExcalidrawElement } from "@sketchi/drawing/excalidraw";
import { slug, uniqueId } from "../../ids";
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

export { ExcalidrawFile } from "@sketchi/drawing/excalidraw";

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

export function flowchartEditsFromExcalidraw(
	document: FlowchartDocument,
	elements: readonly ExcalidrawElement[],
): FlowchartExcalidrawEdits {
	const diagram = flowchartDiagramFromSpec(document);
	const scene = renderFlowchartDiagram(diagram);
	const byElementId = (items: readonly ExcalidrawElement[]) =>
		new Map(Array.map(items, (element) => [element.id, element]));
	const baseline = byElementId(convertSceneToExcalidraw(scene).elements);
	const live = Array.filter(elements, (element) => element["isDeleted"] !== true);
	const byId = byElementId(live);
	const matching = (id: string) => {
		const element = byId.get(id);
		return element?.type === baseline.get(id)?.type ? element : undefined;
	};
	const claimed = new Set(Array.filter(live, (element) => matching(element.id) === element));
	const release = (id: string) => {
		const element = matching(id);
		if (element) claimed.delete(element);
	};
	const boundLabels = new Map<string, ExcalidrawElement>();
	for (const element of live) {
		const container = element["containerId"];
		if (element.type === "text" && typeof container === "string" && !baseline.has(element.id))
			boundLabels.set(container, element);
	}
	const readLabel = (id: string, boundId: string) => {
		const label = matching(id) ?? boundLabels.get(boundId);
		if (label) claimed.add(label);
		return labelText(label);
	};

	const laneIds = new Map(Array.map(diagram.lanes ?? [], ({ id }) => [encodeURIComponent(id), id]));
	const lanes = Array.flatMap(scene.elements, (element) => {
		if (element.type !== "node" || element.rendererRole !== "swimlane") return [];
		const encoded = String.split(element.id, /[:@]/u)[1];
		const id = encoded === undefined ? undefined : laneIds.get(encoded);
		const box = matching(element.id);
		return id && hasBounds(box) ? [{ id, box }] : [];
	});
	const nodes = new Map<string, NodeChanges[string]>();
	const existingSteps = new Map<string, string>();
	for (const node of diagram.nodes) {
		const shape = matching(`node:${node.id}`);
		const labelId = `label:${node.id}`;
		if (!shape) {
			nodes.set(node.id, null);
			release(labelId);
			continue;
		}
		existingSteps.set(shape.id, node.id);
		const text = readLabel(labelId, shape.id);
		const label =
			text && text !== labelText(baseline.get(labelId)) && text !== node.label ? text : undefined;
		const lane = laneAtCenter(shape, lanes);
		const moved = lane !== undefined && lane !== node.lane;
		if (label !== undefined || moved)
			nodes.set(node.id, { ...(label === undefined ? {} : { label }), ...(moved ? { lane } : {}) });
	}

	const disconnect: EdgeEnds[] = [];
	const connect: FlowchartDocumentEdge[] = [];
	const livePairs = new Set<string>();
	for (const edge of diagram.edges) {
		const arrowId = `edge:${edge.id}`;
		const labelId = `${arrowId}:label`;
		const ends = arrowEnds(matching(arrowId));
		const before = arrowEnds(baseline.get(arrowId));
		const incidentToDeletion = nodes.get(edge.source) === null || nodes.get(edge.target) === null;
		if (incidentToDeletion || !ends || !before || ends[0] !== before[0] || ends[1] !== before[1]) {
			release(arrowId);
			release(labelId);
			// Removing a step already removes its incident arrows and may join its neighbors.
			if (!incidentToDeletion) disconnect.push([edge.source, edge.target]);
			continue;
		}
		livePairs.add(edge.id);
		const label = readLabel(labelId, arrowId) || undefined;
		if (label === labelText(baseline.get(labelId)) || label === edge.label) continue;
		// Connect joins a branch with the same label ignoring case. Drop the old pair first
		// so a case-only relabel doesn't rejoin itself and keep its old spelling.
		if (label && edge.label && String.toLowerCase(label) === String.toLowerCase(edge.label))
			disconnect.push([edge.source, edge.target]);
		connect.push(labeledEdge([edge.source, edge.target], label));
	}

	const newArrows = Array.flatMap(live, (arrow) => {
		const ends = baseline.has(arrow.id) ? undefined : arrowEnds(arrow);
		return ends ? [{ arrow, ends }] : [];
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
	const steps = new Map(existingSteps);
	for (const {
		ends: [source, target],
	} of newArrows) {
		const candidate = existingSteps.has(source)
			? target
			: existingSteps.has(target)
				? source
				: undefined;
		if (candidate === undefined || steps.has(candidate) || baseline.has(candidate)) continue;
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
		steps.set(candidate, id);
		claimed.add(shape);
		claimed.add(text);
		nodes.set(id, {
			label,
			...(lane === undefined ? {} : { lane }),
			...(shape.type === "diamond" ? { shape: "diamond" } : {}),
		});
	}
	for (const {
		arrow,
		ends: [start, end],
	} of newArrows) {
		const source = steps.get(start);
		const target = steps.get(end);
		if (source === undefined || target === undefined) continue;
		const pair = flowchartEdgeId(source, target);
		if (livePairs.has(pair)) continue;
		livePairs.add(pair);
		claimed.add(arrow);
		const text = boundLabels.get(arrow.id);
		if (text) claimed.add(text);
		connect.push(labeledEdge([source, target], labelText(text)));
	}

	const edits: FlowchartEdit[] = [];
	if (disconnect.length > 0) edits.push({ op: "disconnect", edges: disconnect });
	if (nodes.size > 0) edits.push({ op: "set", nodes: Record.fromEntries(nodes) });
	if (connect.length > 0) edits.push({ op: "connect", edges: connect });
	return { edits, unrecognizedElements: Array.filter(live, (element) => !claimed.has(element)) };
}
