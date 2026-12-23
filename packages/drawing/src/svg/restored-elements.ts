import { Predicate } from "effect";

import { reindexExcalidrawElements } from "../excalidraw/convert";
import type { ExcalidrawElement } from "../excalidraw/scene";
import { drawingFont } from "./text-lines";

/* Follows Excalidraw 0.18's restore, so a drawing loads here as it does there. */

const LINEAR = new Set(["arrow", "line"]);
const DRAWABLE = new Set([
	...LINEAR,
	"diamond",
	"ellipse",
	"embeddable",
	"frame",
	"freedraw",
	"iframe",
	"image",
	"magicframe",
	"rectangle",
	"text",
]);

const numberOr = (value: unknown, fallback: number) =>
	Predicate.isNumber(value) ? value : fallback;
const textOr = (value: unknown, fallback: string) =>
	Predicate.isString(value) && value !== "" ? value : fallback;

function pointsOf(element: ExcalidrawElement): (readonly [number, number])[] {
	const points = element["points"];
	if (!Array.isArray(points)) return [];
	return points.flatMap((point: unknown) =>
		Array.isArray(point) && Predicate.isNumber(point[0]) && Predicate.isNumber(point[1])
			? [[point[0], point[1]] as const]
			: [],
	);
}

function restoredBinding(element: ExcalidrawElement, binding: unknown) {
	if (!Predicate.isObject(binding)) return null;
	const focus = numberOr(binding["focus"], 0);
	if (element.type !== "arrow" || element["elbowed"] !== true) return { ...binding, focus };
	const fixedPoint = binding["fixedPoint"];
	if (!Array.isArray(fixedPoint)) return null;
	// Excalidraw keeps a ratio off dead center, where an elbow arrow could leave either way.
	const offCenter = (ratio: unknown) =>
		Predicate.isNumber(ratio) && Math.abs(ratio - 0.5) < 1e-4 ? 0.5001 : ratio;
	return { ...binding, focus, fixedPoint: fixedPoint.map(offCenter) };
}

function restoredFields(element: ExcalidrawElement): Record<string, unknown> {
	const { type } = element;
	if (type === "text") {
		const text = textOr(element["text"], "");
		const fontFamily = numberOr(element["fontFamily"], 5);
		const fontSize = numberOr(element["fontSize"], 20);
		const height = numberOr(element["height"], 0);
		return {
			autoResize: element["autoResize"] ?? true,
			containerId: element["containerId"] ?? null,
			fontFamily,
			fontSize,
			lineHeight:
				numberOr(element["lineHeight"], 0) ||
				height / text.split("\n").length / fontSize ||
				drawingFont(fontFamily).lineHeight,
			originalText: textOr(element["originalText"], text),
			text,
			textAlign: element["textAlign"] ?? "left",
			verticalAlign: element["verticalAlign"] ?? "top",
		};
	}
	if (type === "image")
		return {
			crop: element["crop"] ?? null,
			scale: element["scale"] ?? [1, 1],
			status: element["status"] ?? "pending",
		};
	if (type === "frame" || type === "magicframe") return { name: element["name"] ?? null };
	if (type === "freedraw") return { lastCommittedPoint: null, points: pointsOf(element) };
	if (!LINEAR.has(type)) return {};
	const points = pointsOf(element);
	const [offsetX, offsetY] = points[0]!;
	const span = (values: readonly number[]) => Math.max(...values) - Math.min(...values);
	return {
		endArrowhead:
			element["endArrowhead"] === undefined && type === "arrow"
				? "arrow"
				: (element["endArrowhead"] ?? null),
		endBinding: restoredBinding(element, element["endBinding"]),
		height: span(points.map(([, y]) => y)),
		lastCommittedPoint: null,
		points: points.map(([x, y]) => [x - offsetX, y - offsetY]),
		startArrowhead: element["startArrowhead"] ?? null,
		startBinding: restoredBinding(element, element["startBinding"]),
		width: span(points.map(([x]) => x)),
		x: numberOr(element["x"], 0) + offsetX,
		y: numberOr(element["y"], 0) + offsetY,
	};
}

function restoredElement(element: ExcalidrawElement): ExcalidrawElement {
	const [width, height] = [numberOr(element["width"], 0), numberOr(element["height"], 0)];
	return {
		...element,
		angle: numberOr(element["angle"], 0),
		backgroundColor: textOr(element["backgroundColor"], "transparent"),
		boundElements: Array.isArray(element["boundElements"]) ? element["boundElements"] : [],
		fillStyle: textOr(element["fillStyle"], "solid"),
		frameId: element["frameId"] ?? null,
		groupIds: element["groupIds"] ?? [],
		height: Math.abs(height),
		index: element["index"] ?? null,
		isDeleted: false,
		link: element["link"] ?? null,
		locked: element["locked"] ?? false,
		opacity: numberOr(element["opacity"], 100),
		roughness: numberOr(element["roughness"], 1),
		roundness: element["roundness"] ?? null,
		seed: numberOr(element["seed"], 1),
		strokeColor: textOr(element["strokeColor"], "#1e1e1e"),
		strokeStyle: textOr(element["strokeStyle"], "solid"),
		strokeWidth: numberOr(element["strokeWidth"], 0) || 2,
		updated: numberOr(element["updated"], 1),
		version: numberOr(element["version"], 1),
		versionNonce: numberOr(element["versionNonce"], 0),
		width: Math.abs(width),
		x: numberOr(element["x"], 0) + Math.min(0, width),
		y: numberOr(element["y"], 0) + Math.min(0, height),
		...restoredFields(element),
	};
}

function isVisible(element: ExcalidrawElement): boolean {
	if (element["isDeleted"] === true || !DRAWABLE.has(element.type)) return false;
	if (LINEAR.has(element.type) || element.type === "freedraw") return pointsOf(element).length > 1;
	if (element.type === "text" && textOr(element["text"], "") === "") return false;
	return numberOr(element["width"], 0) !== 0 || numberOr(element["height"], 0) !== 0;
}

function withOwnIds(elements: readonly ExcalidrawElement[]): ExcalidrawElement[] {
	const taken = new Set(elements.map(({ id }) => id));
	const seen = new Set<string>();
	return elements.map((element) => {
		let { id } = element;
		for (let copy = 2; seen.has(id); copy += 1) {
			const candidate = `${element.id}-${copy}`;
			if (!taken.has(candidate)) id = candidate;
		}
		seen.add(id);
		return id === element.id ? element : { ...element, id };
	});
}

function repairReferences(elements: readonly ExcalidrawElement[]): void {
	const byId = new Map(elements.map((element) => [element.id, element]));
	const known = (id: unknown) => (Predicate.isString(id) ? byId.get(id) : undefined);
	const boundTo = (element: ExcalidrawElement) => element["boundElements"] as readonly unknown[];
	for (const element of elements) {
		if (!known(element["frameId"])) element["frameId"] = null;
		for (const end of ["startBinding", "endBinding"]) {
			const binding = element[end];
			if (Predicate.isObject(binding) && !(element.type === "arrow" && known(binding["elementId"])))
				element[end] = null;
		}
		const bound = new Set<unknown>();
		element["boundElements"] = boundTo(element).filter((reference) => {
			const id = Predicate.isObject(reference) ? reference["id"] : undefined;
			const target = known(id);
			if (!target || bound.has(id)) return false;
			if (target.type === "text") target["containerId"] ??= element.id;
			return bound.add(id);
		});
	}
	for (const element of elements) {
		if (element.type !== "text") continue;
		const container = known(element["containerId"]);
		if (!container) element["containerId"] = null;
		else if (
			!boundTo(container).some(
				(reference) => Predicate.isObject(reference) && reference["id"] === element.id,
			)
		)
			container["boundElements"] = [...boundTo(container), { type: "text", id: element.id }];
	}
}

function indicesAscend(elements: readonly ExcalidrawElement[]): boolean {
	return elements.every((element, position) => {
		const [index, before] = [element["index"], elements[position - 1]?.["index"]];
		return Predicate.isString(index) && (!Predicate.isString(before) || index > before);
	});
}

/** Copies the visible elements with every field Excalidraw fills in or repairs on load. */
export function restoredElements(elements: readonly ExcalidrawElement[]): ExcalidrawElement[] {
	const restored = withOwnIds(elements.filter(isVisible).map(restoredElement));
	repairReferences(restored);
	if (!indicesAscend(restored)) reindexExcalidrawElements(restored);
	return restored;
}
