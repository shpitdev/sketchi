import type { FlowchartEdit } from "@sketchi/diagrams/families/flowchart/edits";
import type { ExcalidrawElement } from "@sketchi/drawing/excalidraw";
import { Predicate, String } from "effect";

const GEOMETRY_TOLERANCE = 1;
const BINDING_TOLERANCE = 0.01;
const STYLE_TOLERANCE = 1e-6;

/** Properties a person can change that flowchart edits never carry. */
const STYLE_FIELDS = [
	"type",
	"angle",
	"strokeColor",
	"backgroundColor",
	"fillStyle",
	"strokeWidth",
	"strokeStyle",
	"roughness",
	"opacity",
	"roundness",
	"groupIds",
	"frameId",
	"link",
	"locked",
	"fontSize",
	"fontFamily",
	"lineHeight",
	"textAlign",
	"verticalAlign",
	"autoResize",
	"containerId",
	"labelPosition",
	"startArrowhead",
	"endArrowhead",
	"elbowed",
] as const;

function sameValue(left: unknown, right: unknown, tolerance: number): boolean {
	if (typeof left === "number" && typeof right === "number")
		return Math.abs(left - right) <= tolerance;
	if (Array.isArray(left) && Array.isArray(right))
		return (
			left.length === right.length &&
			left.every((member, index) => sameValue(member, right[index], tolerance))
		);
	if (Predicate.isObject(left) && Predicate.isObject(right)) {
		const keys = new Set([...Object.keys(left), ...Object.keys(right)]);
		return [...keys].every((key) => sameValue(left[key], right[key], tolerance));
	}
	return (left ?? null) === (right ?? null);
}

function sameGeometry(left: ExcalidrawElement, right: ExcalidrawElement): boolean {
	return (
		["x", "y", "width", "height", "points"].every((field) =>
			sameValue(left[field], right[field], GEOMETRY_TOLERANCE),
		) &&
		["startBinding", "endBinding"].every((field) =>
			sameValue(left[field], right[field], BINDING_TOLERANCE),
		)
	);
}

function sameSize(left: ExcalidrawElement, right: ExcalidrawElement): boolean {
	return ["width", "height"].every((field) =>
		sameValue(left[field], right[field], GEOMETRY_TOLERANCE),
	);
}

function textOf(element: ExcalidrawElement): string | undefined {
	const text = element["originalText"] ?? element["text"];
	return typeof text === "string" ? String.trim(String.replace(text, /\s+/gu, " ")) : undefined;
}

function stepOf(id: string): string | undefined {
	return /^(?:node|label|description):(.+)$/u.exec(id)?.[1];
}

function pairOf(id: string): string | undefined {
	return /^edge:(.+?)(?::label)?$/u.exec(id)?.[1];
}

function boundStep(element: ExcalidrawElement, field: "startBinding" | "endBinding") {
	const binding = element[field];
	const target = Predicate.isObject(binding) ? binding["elementId"] : undefined;
	return typeof target === "string" ? stepOf(target) : undefined;
}

function offset(from: ExcalidrawElement, to: ExcalidrawElement) {
	return {
		x: Number(to["x"]) - Number(from["x"]),
		y: Number(to["y"]) - Number(from["y"]),
	};
}

interface ExplainedChanges {
	readonly moved: Set<string>;
	readonly relabeled: Set<string>;
	readonly noted: Set<string>;
	readonly deleted: Set<string>;
	readonly changedPairs: Set<string>;
}

function explainedChanges(edits: ReadonlyArray<FlowchartEdit>): ExplainedChanges {
	const changes: ExplainedChanges = {
		moved: new Set(),
		relabeled: new Set(),
		noted: new Set(),
		deleted: new Set(),
		changedPairs: new Set(),
	};
	for (const edit of edits) {
		if (edit.op === "set") {
			for (const [id, change] of Object.entries(edit.nodes ?? {})) {
				if (change === null) changes.deleted.add(id);
				if (!Predicate.isObject(change)) continue;
				if ("position" in change || "lane" in change) changes.moved.add(id);
				if ("label" in change) changes.relabeled.add(id);
				if ("note" in change) changes.noted.add(id);
			}
		} else if (edit.op === "connect" || edit.op === "disconnect") {
			for (const [source, target] of edit.edges) {
				if (typeof source === "string" && typeof target === "string")
					changes.changedPairs.add(`${source}->${target}`);
			}
		}
	}
	return changes;
}

/**
 * True when every difference between the render a canvas came from and the pulled canvas is
 * one the flowchart edits reproduce: moved, relabeled, annotated, added or deleted steps and
 * arrows, and the arrows, their labels and attached elements that follow a moved step. Styling, resizing,
 * rotation, reshaped arrows, moved labels and reordering are not carried by edits.
 */
export function editsExplainCanvas(
	rendered: ReadonlyArray<ExcalidrawElement>,
	pulled: ReadonlyArray<ExcalidrawElement>,
	edits: ReadonlyArray<FlowchartEdit>,
): boolean {
	const changes = explainedChanges(edits);
	const live = pulled.filter((element) => element["isDeleted"] !== true);
	const before = new Map(rendered.map((element) => [element.id, element]));
	const after = new Map(live.map((element) => [element.id, element]));
	const stepOffsets = [...changes.moved].flatMap((step) => {
		const from = before.get(`node:${step}`);
		const to = after.get(`node:${step}`);
		return from && to ? [{ step, offset: offset(from, to) }] : [];
	});
	const deletedGroups = new Set(
		[...changes.deleted].flatMap((step) => {
			const groups = before.get(`node:${step}`)?.["groupIds"];
			return Array.isArray(groups) ? groups : [];
		}),
	);

	const removalExplained = (element: ExcalidrawElement) => {
		const step = stepOf(element.id);
		if (step !== undefined)
			return (
				changes.deleted.has(step) ||
				(String.startsWith(element.id, "description:") && changes.noted.has(step))
			);
		const pair = pairOf(element.id);
		if (pair !== undefined) return changes.changedPairs.has(pair);
		const groups = element["groupIds"];
		return Array.isArray(groups) && groups.some((group) => deletedGroups.has(group));
	};

	const textExplained = (id: string) => {
		const step = stepOf(id);
		if (String.startsWith(id, "label:") && step !== undefined) return changes.relabeled.has(step);
		if (String.startsWith(id, "description:") && step !== undefined) return changes.noted.has(step);
		const pair = pairOf(id);
		return String.endsWith(id, ":label") && pair !== undefined && changes.changedPairs.has(pair);
	};

	const followsMovedStep = (from: ExcalidrawElement, to: ExcalidrawElement) => {
		if (!sameSize(from, to)) return false;
		const moved = offset(from, to);
		const groups = Array.isArray(from["groupIds"]) ? from["groupIds"] : [];
		return stepOffsets.some(({ step, offset: stepOffset }) => {
			const shape = before.get(`node:${step}`);
			const shapeGroups = Array.isArray(shape?.["groupIds"]) ? shape["groupIds"] : [];
			const attached =
				from["containerId"] === `node:${step}` ||
				groups.some((group) => shapeGroups.includes(group));
			return attached && sameValue(moved, stepOffset, GEOMETRY_TOLERANCE);
		});
	};

	const geometryExplained = (from: ExcalidrawElement, to: ExcalidrawElement): boolean => {
		const step = stepOf(from.id);
		if (String.startsWith(from.id, "node:") && step !== undefined && changes.moved.has(step))
			return sameSize(from, to);
		if (from.type === "arrow") {
			const pair = pairOf(from.id);
			if (pair !== undefined && changes.changedPairs.has(pair)) return true;
			const ends = [boundStep(from, "startBinding"), boundStep(from, "endBinding")];
			const sameEnds =
				boundStep(to, "startBinding") === ends[0] && boundStep(to, "endBinding") === ends[1];
			return sameEnds && ends.some((end) => end !== undefined && changes.moved.has(end));
		}
		// Excalidraw places and sizes an arrow's own label when the arrow moves.
		const container = from["containerId"];
		const held = typeof container === "string" ? before.get(container) : undefined;
		const holder = held && after.get(held.id);
		if (held?.type === "arrow" && holder)
			return !sameGeometry(held, holder) && geometryExplained(held, holder);
		return followsMovedStep(from, to);
	};

	for (const [id, from] of before) {
		const to = after.get(id);
		if (!to) {
			if (!removalExplained(from)) return false;
			continue;
		}
		if (!STYLE_FIELDS.every((field) => sameValue(from[field], to[field], STYLE_TOLERANCE)))
			return false;
		const textChanged = textOf(from) !== textOf(to);
		if (textChanged && !textExplained(id)) return false;
		if (!textChanged && !sameGeometry(from, to) && !geometryExplained(from, to)) return false;
	}

	const keptBefore = rendered.filter((element) => after.has(element.id)).map(({ id }) => id);
	const keptAfter = live.filter((element) => before.has(element.id)).map(({ id }) => id);
	return sameValue(keptBefore, keptAfter, 0);
}
