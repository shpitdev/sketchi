import { type CanvasPoint, fnv1a32 } from "@sketchi/drawing";
import { Equal } from "effect";

import {
	arrowsUnderRings,
	withLabelsClear,
	withLabelsOnArrows,
	withLabelsOnLongestRuns,
} from "./arrow-labels";
import {
	copyThroughGap,
	isOnOneParticipant,
	isRouted,
	isSelfCall,
	isSelfLoop,
	joinedBy,
	joinsSequence,
	joinsTables,
	loopHeldBy,
	redrawnCopy,
	selfCallCopy,
	soleBarOfLoop,
	withArrowListed,
} from "./attached-arrows";
import { isSameRoute, labelAnchor } from "./connector-routes";
import { isRing, ringedEnds, ringsByArrow, withRingsOnCopies } from "./end-marks";
import { isPutByHand } from "./label-places";
import { takenIds, unusedId, withAdded, withParts } from "./scene-edits";
import {
	ARROW_ENDS,
	type ArrowEnd,
	bindingOf,
	boundElementsOf,
	boxOf,
	changed,
	containerIdOf,
	type DrawingScene,
	elementById,
	frameIdOf,
	groupIdsOf,
	isArrow,
	isLocked,
	isSketchiMade,
	labelOf,
	middleOfBox,
	NODE_PART_GROUP,
	numberOr,
	ownerOf,
	replaced,
	routeOf,
	type SceneElement,
	sequenceHeaderIdOf,
} from "./scene-elements";

/**
 * The selected elements with everything that belongs to them, connectors inside a frame included.
 * A ring goes with the arrow it is on, not with its table. One selected by itself or locked is
 * copied as it was selected.
 */
export function copiedIds(scene: DrawingScene, selected: ReadonlySet<string>): ReadonlySet<string> {
	const ids = withParts(scene, selected);
	const isInside = (id: string | undefined) => {
		const element = id === undefined ? undefined : elementById(scene, id);
		const frameId = element && frameIdOf(element);
		return frameId !== undefined && selected.has(frameId);
	};
	const arrows = scene.elements.flatMap((element) =>
		isArrow(element) && ARROW_ENDS.every((end) => isInside(bindingOf(element, end)?.elementId))
			? [element.id]
			: [],
	);
	const copied = withParts(scene, new Set([...ids, ...arrows]));
	const isRingId = (id: string) => isRing(elementById(scene, id)!);
	if ([...copied].every(isRingId)) return copied;
	const onCopied = new Set(ringedEnds(scene, copied).map(({ ring }) => ring.id));
	return new Set(
		scene.elements.flatMap((element) => {
			const goesWithArrow = isRing(element) && !isLocked(element);
			return (goesWithArrow ? onCopied : copied).has(element.id) ? [element.id] : [];
		}),
	);
}

/** Part of a drawing, ready to insert elsewhere. */
export const fragmentOf = (scene: DrawingScene, ids: ReadonlySet<string>): DrawingScene => ({
	...scene,
	elements: scene.elements.filter(({ id }) => ids.has(id)),
});

const LABEL = ":label";

/** New names for whatever the drawing already uses; names that mark a part keep marking it. */
function renaming(scene: DrawingScene, fragment: readonly SceneElement[], isFromHere: boolean) {
	const taken = takenIds(scene);
	const canRejoinParts = isFromHere && !fragment.some(sequenceHeaderIdOf);
	const rejoining = new Set(canRejoinParts ? fragment.map(({ id }) => id) : []);
	for (const element of scene.elements) {
		const headerId = sequenceHeaderIdOf(element);
		if (headerId !== undefined && !rejoining.has(headerId)) taken.add(headerId);
	}
	const claim = (wanted: string) => {
		const id = unusedId(taken, wanted);
		taken.add(id);
		return id;
	};
	const ids = new Map<string, string>();
	const ownerIdOf = (element: SceneElement) =>
		sequenceHeaderIdOf(element) ??
		(element.id.endsWith(LABEL) ? element.id.slice(0, -LABEL.length) : undefined);
	for (const element of fragment)
		if (ownerIdOf(element) === undefined) ids.set(element.id, claim(element.id));
	for (const element of fragment) {
		const ownerId = ownerIdOf(element);
		if (ownerId === undefined) continue;
		const isPart = sequenceHeaderIdOf(element) !== undefined;
		const owner = ids.get(ownerId) ?? (isPart ? `${ownerId}:detached` : ownerId);
		ids.set(element.id, claim(`${owner}${element.id.slice(ownerId.length)}`));
	}
	const groups = new Map<string, string>();
	const group = (name: string): string => {
		const known = groups.get(name);
		if (known !== undefined) return known;
		const [suffix] = NODE_PART_GROUP.exec(name) ?? [];
		const owner = suffix === undefined ? undefined : ids.get(name.slice(0, -suffix.length));
		const next = owner === undefined ? claim(name) : `${owner}${suffix}`;
		groups.set(name, next);
		return next;
	};
	return { group, ids };
}

/** Adds a fragment's images, under a new name where the drawing has another image by the same one. */
function withFiles(files: DrawingScene["files"], fragment: DrawingScene) {
	const merged: Record<string, unknown> = { ...files };
	const renamed = new Map<string, string>();
	for (const { fileId } of fragment.elements) {
		if (typeof fileId !== "string" || !Object.hasOwn(fragment.files, fileId)) continue;
		const file = fragment.files[fileId];
		const known = merged[fileId];
		if (known === undefined || Equal.equals(known, file)) {
			merged[fileId] = file;
			continue;
		}
		if (renamed.has(fileId)) continue;
		const id = unusedId(new Set(Object.keys(merged)), fileId);
		renamed.set(fileId, id);
		merged[id] = typeof file === "object" && file !== null ? { ...file, id } : file;
	}
	return { files: merged, renamed };
}

/**
 * Places the label of a self-message that a cut and a paste left as a line between two bars. One
 * put by hand goes with the pasted bar; any other goes beside the line. Both stay off what they
 * would cover, apart from a bar somebody put the label on. `before` names what was cut as pasted.
 */
function withPutBackLabel(
	scene: DrawingScene,
	before: DrawingScene,
	copy: SceneElement,
	redrawn: SceneElement,
	hasPastedBar: boolean,
): DrawingScene {
	const [original, was] = [elementById(before, copy.id), labelOf(before, copy.id)];
	const label = labelOf(scene, copy.id);
	const arrowIds = new Set([copy.id]);
	if (hasPastedBar && original && was && label && isPutByHand(original, was)) {
		const anchors = new Map([[copy.id, labelAnchor(routeOf(redrawn), boxOf(label))]]);
		return withLabelsClear(scene, before, arrowIds, anchors);
	}
	return withLabelsClear(withLabelsOnArrows(scene, new Map([[copy.id, copy]])), before, arrowIds);
}

/**
 * Puts each ring copied without its table back in that table's group, or leaves it out when the
 * copy of its arrow does not join the table again.
 */
function withRingsRegrouped(
	copies: readonly SceneElement[],
	from: DrawingScene,
	ids: ReadonlyMap<string, string>,
) {
	const arrows = new Map(copies.filter(isArrow).map((arrow) => [arrow.id, arrow]));
	const rejoining = new Map<string, SceneElement | undefined>();
	for (const { arrowId, end, ring, table } of ringedEnds(from, new Set(ids.keys()))) {
		const ringId = ids.get(ring.id);
		if (ringId === undefined || ids.has(table.id)) continue;
		const arrow = arrows.get(ids.get(arrowId)!);
		const isJoined = arrow && bindingOf(arrow, end)?.elementId === table.id;
		rejoining.set(ringId, isJoined ? ring : undefined);
	}
	return {
		copies: copies.flatMap((copy) => {
			if (!rejoining.has(copy.id)) return [copy];
			const ring = rejoining.get(copy.id);
			return ring ? [{ ...copy, groupIds: groupIdsOf(ring) }] : [];
		}),
		regrouped: new Set(rejoining.keys()),
	};
}

export interface Inserted {
	readonly ids: readonly string[];
	readonly scene: DrawingScene;
}

/**
 * Adds a copy of the fragment, moved by `offset`. When it came `from` this same drawing, a
 * connector whose shape was not copied joins the original shape again. A loop copied without one
 * of its two bars does so only when `isCutPutBack`.
 */
export function insertFragment(
	scene: DrawingScene,
	fragment: DrawingScene,
	offset: CanvasPoint,
	from: DrawingScene | undefined,
	isCutPutBack: boolean,
): Inserted {
	const { group, ids } = renaming(scene, fragment.elements, from !== undefined);
	const { files, renamed } = withFiles(scene.files, fragment);
	const isHere = (id: string) => from !== undefined && elementById(scene, id) !== undefined;
	const rejoined = new Map<string, SceneElement>();

	const leavesBarBehind = (arrow: SceneElement) => {
		if (!from || isCutPutBack) return false;
		const joined = joinedBy(from, arrow);
		const { end, start } = joined;
		if (!isSelfLoop(arrow, joined)) return false;
		if (!start || !end) return true;
		return isOnOneParticipant(joined) && ids.has(start.id) !== ids.has(end.id);
	};

	const bindingFor = (arrow: SceneElement, end: "end" | "start", keepsOriginals: boolean) => {
		const binding = bindingOf(arrow, end);
		if (!binding) return arrow[`${end}Binding`];
		const elementId = ids.get(binding.elementId);
		if (elementId !== undefined) return { ...binding, elementId };
		return keepsOriginals && isHere(binding.elementId) ? binding : null;
	};
	const renamedCopies = fragment.elements.map((element): SceneElement => {
		const id = ids.get(element.id)!;
		const { fileId } = element;
		const containerId = containerIdOf(element);
		const frameId = frameIdOf(element);
		const fields: Record<string, unknown> = {
			boundElements: boundElementsOf(element).flatMap((bound) => {
				const boundId = ids.get(bound.id);
				return boundId === undefined ? [] : [{ ...bound, id: boundId }];
			}),
			groupIds: groupIdsOf(element).map(group),
			id,
			x: numberOr(element["x"], 0) + offset.x,
			y: numberOr(element["y"], 0) + offset.y,
		};
		if (containerId !== undefined) fields["containerId"] = ids.get(containerId) ?? null;
		if (frameId !== undefined)
			fields["frameId"] = ids.get(frameId) ?? (isHere(frameId) ? frameId : null);
		if (typeof fileId === "string" && renamed.has(fileId)) fields["fileId"] = renamed.get(fileId);
		if (id !== element.id && isSketchiMade(element)) fields["seed"] = fnv1a32(id, "seed");
		if (isArrow(element)) {
			const ends = ARROW_ENDS.map((end) => bindingOf(element, end)?.elementId);
			const joinsCopy = ends.some((joined) => joined !== undefined && ids.has(joined));
			// A copy of a lone hand-drawn arrow joined to the same shapes would hide the original.
			const keepsOriginals = (joinsCopy || isRouted(element)) && !leavesBarBehind(element);
			for (const end of ARROW_ENDS)
				fields[`${end}Binding`] = bindingFor(element, end, keepsOriginals);
			const isRejoined = ends.some(
				(joined) => joined !== undefined && !ids.has(joined) && keepsOriginals && isHere(joined),
			);
			if (isRejoined) rejoined.set(id, element);
		}
		return changed(element, fields);
	});

	const { copies, regrouped } = from
		? withRingsRegrouped(renamedCopies, from, ids)
		: { copies: renamedCopies, regrouped: new Set<string>() };

	const withPastedNames = (drawing: DrawingScene) =>
		replaced(drawing, (element) => {
			const id = ids.get(element.id);
			return id === undefined || id === element.id ? element : { ...element, id };
		});
	let next: DrawingScene = withAdded({ ...scene, files }, copies);
	const copiedRings = from && ringsByArrow(from, (id) => ids.has(id));
	const unplaced = new Set(
		[...rejoined.values()].flatMap(
			({ id }) => copiedRings?.get(id)?.ringIds.map((ringId) => ids.get(ringId)!) ?? [],
		),
	);
	const ringMiddles = next.elements.flatMap((element) =>
		isRing(element) && !unplaced.has(element.id) ? [middleOfBox(boxOf(element))] : [],
	);
	const throughGaps: string[] = [];
	for (const [id, original] of rejoined) {
		const copy = elementById(next, id)!;
		const was = joinedBy(from!, original);
		const bar = soleBarOfLoop(from!, original);
		const barNow = bar && elementById(next, bar.id);
		const loop = selfCallCopy(next, copy, original, was);
		const rings = copiedRings?.get(original.id);
		const ringsAround = {
			ends: rings?.ends ?? new Set<ArrowEnd>(),
			middlesOn: rings?.middlesOn ?? (() => []),
			others: ringMiddles,
		};
		const fitted = barNow
			? loopHeldBy(copy, original, bar, barNow)
			: (loop?.arrow ?? redrawnCopy(next, copy, original, was, offset, ringsAround));
		const throughGap = copyThroughGap(next, fitted, original, ringsAround);
		if (throughGap) throughGaps.push(id);
		const redrawn = throughGap ?? fitted;
		if (rings) ringMiddles.push(...rings.middlesOn(routeOf(redrawn)));
		const joins = joinedBy(next, redrawn);
		const shapes = new Set([joins.start, joins.end].flatMap((shape) => (shape ? [shape.id] : [])));
		const placed = replaced(loop?.scene ?? next, (element) =>
			element.id === id ? redrawn : element,
		);
		const isPutBackAsLine =
			isCutPutBack && joinsSequence(joins) && isSelfCall(next, copy) && !isSelfLoop(redrawn, joins);
		const hasPastedBar = copies.some((shape) => shapes.has(shape.id));
		next = withArrowListed(
			isPutBackAsLine
				? withPutBackLabel(placed, withPastedNames(from!), copy, redrawn, hasPastedBar)
				: withLabelsOnArrows(placed, new Map([[id, loop?.asCopied ?? copy]])),
			id,
			shapes,
		);
	}
	if (from) {
		next = withRingsOnCopies(next, from, ids, new Set(rejoined.keys()));
		const redrawnLinks = [...rejoined].flatMap(([id, original]) => {
			const copy = elementById(next, id)!;
			const isRedrawn = !isSameRoute(routeOf(original), routeOf(copy));
			return isRedrawn && joinsTables(joinedBy(next, copy)) ? [id] : [];
		});
		const rings = new Set(ringedEnds(next, new Set(rejoined.keys())).map(({ ring }) => ring.id));
		const pasted = withPastedNames(from);
		const known = { ...pasted, elements: [...from.elements, ...pasted.elements] };
		const underRings = arrowsUnderRings(next, known, (id) => rings.has(id));
		next = withLabelsClear(next, known, new Set([...redrawnLinks, ...underRings]));
		next = withLabelsOnLongestRuns(next, known, throughGaps);
	}
	return {
		ids: copies.flatMap((copy) =>
			ownerOf(next, copy) === undefined && !regrouped.has(copy.id) ? [copy.id] : [],
		),
		scene: next,
	};
}
