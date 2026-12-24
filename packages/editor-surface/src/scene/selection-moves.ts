import type { CanvasPoint } from "@sketchi/drawing";

import { joinedBy, withRoutesHeld } from "./attached-arrows";
import { overlaps } from "./clear-label-place";
import { editedWith, moveElements, reframed } from "./scene-edits";
import {
	type Box,
	boxOf,
	changed,
	type DrawingScene,
	elementById,
	isArrow,
	isLocked,
	isOnSequence,
	joinedShapes,
	labelOf,
	rendererRoleOf,
	replaced,
	type SceneElement,
	sequenceHeaderIdOf,
} from "./scene-elements";

const HEADER_CLEARANCE = 12;

const participantPartsOf = (scene: DrawingScene, headerIds: ReadonlySet<string>) =>
	scene.elements.filter((element) => headerIds.has(sequenceHeaderIdOf(element) ?? ""));

const idsOfUnlocked = (elements: readonly SceneElement[]) =>
	elements.flatMap((element) => (isLocked(element) ? [] : [element.id]));

const isLifeline = (element: SceneElement) => rendererRoleOf(element) === "sequence-lifeline";

const isActivation = (element: SceneElement) => rendererRoleOf(element) === "sequence-activation";

function nestedActivationIdsOf(scene: DrawingScene, ids: ReadonlySet<string>): string[] {
	const nestedBy = new Map<string, string[]>();
	for (const arrow of scene.elements) {
		if (!isArrow(arrow)) continue;
		const { end, start } = joinedBy(scene, arrow);
		if (!start || !end || start.id === end.id || isLocked(end)) continue;
		if (!isActivation(start) || !isActivation(end)) continue;
		const headerId = sequenceHeaderIdOf(start);
		if (headerId === undefined || headerId !== sequenceHeaderIdOf(end)) continue;
		nestedBy.set(start.id, [...(nestedBy.get(start.id) ?? []), end.id]);
	}
	const reached = new Set(ids);
	for (const id of reached) for (const nestedId of nestedBy.get(id) ?? []) reached.add(nestedId);
	return [...reached].filter((id) => !ids.has(id));
}

const bottomOf = ({ height, y }: Box) => y + height;

function lowestHeaderBottom(
	scene: DrawingScene,
	header: Box,
	partIds: ReadonlySet<string>,
): number {
	const below = {
		x: header.x - HEADER_CLEARANCE,
		y: bottomOf(header),
		width: header.width + 2 * HEADER_CLEARANCE,
		height: Infinity,
	};
	const limits = scene.elements.flatMap((element): number[] => {
		const box = boxOf(element);
		const isOwn = partIds.has(element.id);
		if (isLifeline(element)) return isOwn ? [bottomOf(box)] : [];
		if (isOnSequence(element)) return isOwn || overlaps(box, below) ? [box.y] : [];
		const joined = isArrow(element) ? joinedShapes(scene, element).filter(isOnSequence) : [];
		if (joined.length === 0) return [];
		const label = labelOf(scene, element.id);
		const labelBox = label && boxOf(label);
		return [
			...(joined.some(({ id }) => partIds.has(id)) || overlaps(box, below) ? [box.y] : []),
			...(labelBox && overlaps(labelBox, below) ? [labelBox.y] : []),
		];
	});
	return Math.min(...limits) - HEADER_CLEARANCE;
}

function moveHeaderAlongRows(
	scene: DrawingScene,
	headerId: string,
	parts: readonly SceneElement[],
	{ x, y }: CanvasPoint,
): DrawingScene {
	const sideways = moveElements(scene, new Set([headerId, ...idsOfUnlocked(parts)]), { x, y: 0 });
	const header = boxOf(elementById(sideways, headerId)!);
	const lifelineId = parts.find((part) => isLifeline(part) && !isLocked(part))?.id;
	const lifeline = lifelineId === undefined ? undefined : elementById(sideways, lifelineId);
	const top = Math.max(bottomOf(header), lifeline ? boxOf(lifeline).y : -Infinity);
	const lowest = lowestHeaderBottom(sideways, header, new Set(parts.map(({ id }) => id)));
	const down = Math.min(y, Math.max(0, Math.floor(lowest - top)));
	const moved = moveElements(sideways, new Set([headerId]), { x: 0, y: down });
	if (!lifeline || down === 0) return moved;
	const box = boxOf(lifeline);
	const stretched = replaced(moved, (element) =>
		element.id === lifeline.id
			? changed(element, { height: box.height - down, y: box.y + down })
			: element,
	);
	return withRoutesHeld(moved, stretched, lifeline.id);
}

export function moveSelection(
	scene: DrawingScene,
	selection: readonly string[],
	delta: CanvasPoint,
): DrawingScene {
	const selected = new Set(selection);
	const ownParts = participantPartsOf(scene, selected);
	const homed = new Set([...selection, ...idsOfUnlocked(ownParts)]);
	const [headerId] = selection;
	if (headerId !== undefined && selected.size === 1 && ownParts.length > 0)
		return reframed(moveHeaderAlongRows(scene, headerId, ownParts, delta), homed);
	const edited = editedWith(scene, selected);
	const nestedIds = nestedActivationIdsOf(scene, edited);
	const carriedIds = [...idsOfUnlocked(participantPartsOf(scene, edited)), ...nestedIds];
	const moved = moveElements(scene, new Set([...selection, ...carriedIds]), delta);
	return reframed(moved, new Set([...homed, ...nestedIds]));
}
