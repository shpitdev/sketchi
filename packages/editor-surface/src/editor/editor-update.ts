import {
	bindableAt,
	contentBox,
	enclosedBy,
	groupOf,
	hitAt,
	reachable,
	selectedGroup,
} from "../scene/hit-test";
import { problemsText, readDrawing } from "../scene/opened-scene";
import {
	canResize,
	createConnector,
	createShape,
	createText,
	deletedWith,
	deleteElements,
	editableText,
	moveArrowEnd,
	type NewShape,
	reconnect,
	reframed,
	renameElement,
	resizeElement,
} from "../scene/scene-edits";
import {
	bindingOf,
	drawnBoxOf,
	type DrawingScene,
	elementById,
	isLocked,
	middleOfBox,
	unionOf,
} from "../scene/scene-elements";
import { copiedIds, fragmentOf, insertFragment } from "../scene/scene-insert";
import { moveSelection } from "../scene/selection-moves";
import { between, fitted, marginOf, middleOf, revealed, toDrawing, zoomed } from "./camera";
import type { Pointer } from "./editor-messages";
import {
	type Camera,
	type EditorModel,
	type EditorProps,
	Gesture,
	type Position,
	type Tool,
	type Viewport,
} from "./editor-model";
import { placedBox, spanBetween, withGesture } from "./gesture-edits";
import { redrawBetween, redrawEnds } from "./redraw";
import { gripAt } from "./selection-handles";

const HISTORY_LIMIT = 100;
const PASTE_STEP = 24;
/** Also how long kept elements take to slide, so they move in step with the camera. */
export const EASE_MILLISECONDS = 320;
const LONGEST_PASTED_TEXT = 20_000;
const DRAG_SLOP = { mouse: 3, touch: 8 } as const;
const REACH = { mouse: 8, touch: 18 } as const;

export const initialEditor = ({
	followsScene,
	isAnimated,
	openingCamera,
	openingNotice,
	scene,
}: EditorProps): EditorModel => ({
	camera: openingCamera ?? { x: 0, y: 0, zoom: 1 },
	clipboard: null,
	draft: null,
	fingers: [],
	followsFit: true,
	future: [],
	gesture: Gesture.Idle(),
	isSpaceHeld: false,
	notice: openingNotice === null ? null : { id: 1, isProblem: true, text: openingNotice },
	original: scene,
	past: [],
	present: scene,
	redraw: followsScene && isAnimated ? redrawBetween(null, scene) : null,
	run: null,
	selection: [],
	easing: openingCamera && { elapsed: 0, from: openingCamera },
	tool: "select",
	viewport: null,
});

export const withNotice = (model: EditorModel, text: string, isProblem = false): EditorModel => ({
	...model,
	notice: { id: (model.notice?.id ?? 0) + 1, isProblem, text },
});

const withCamera = (model: EditorModel, camera: Camera): EditorModel => ({
	...model,
	camera,
	followsFit: false,
	easing: null,
});

/** Keeps an edit. Edits sharing a `run` undo together. */
function edited(model: EditorModel, scene: DrawingScene, run: string | null = null): EditorModel {
	if (scene === model.present) return model;
	const continues = run !== null && model.run === run;
	return {
		...model,
		future: [],
		past: continues ? model.past : [...model.past, model.present].slice(-HISTORY_LIMIT),
		present: scene,
		run,
	};
}

const settled = (model: EditorModel): EditorModel => ({ ...model, gesture: Gesture.Idle() });

export function measured(model: EditorModel, viewport: Viewport, props: EditorProps): EditorModel {
	const isResized =
		model.viewport?.width !== viewport.width || model.viewport.height !== viewport.height;
	return {
		...model,
		camera:
			isResized && model.followsFit && !model.easing
				? fitted(model.present, viewport, props)
				: model.camera,
		viewport,
	};
}

/** Shows the scene the page passed in, in place of the one on the canvas. */
export function following(model: EditorModel, props: EditorProps): EditorModel {
	const { camera, present, viewport } = model;
	const next = { ...initialEditor(props), viewport };
	if (!viewport) return next;
	return props.isAnimated
		? {
				...next,
				camera,
				easing: { elapsed: 0, from: camera },
				redraw: redrawBetween(present, props.scene),
			}
		: fittedToView(next, props);
}

export const passedFrame = (
	model: EditorModel,
	milliseconds: number,
	props: EditorProps,
): EditorModel => easedFurther(redrawnFurther(model, milliseconds), milliseconds, props);

function redrawnFurther(model: EditorModel, milliseconds: number): EditorModel {
	const { redraw, viewport } = model;
	if (!redraw || !viewport) return model;
	const elapsed = redraw.elapsed + milliseconds;
	const isDone = elapsed >= redrawEnds(redraw, EASE_MILLISECONDS);
	return { ...model, redraw: isDone ? null : { ...redraw, elapsed } };
}

function easedFurther(model: EditorModel, milliseconds: number, props: EditorProps): EditorModel {
	const { present, easing, viewport } = model;
	if (!easing || !viewport) return model;
	const elapsed = easing.elapsed + milliseconds;
	const left = Math.max(0, 1 - elapsed / EASE_MILLISECONDS);
	return {
		...model,
		camera: between(easing.from, fitted(present, viewport, props), 1 - left ** 3),
		easing: left === 0 ? null : { ...easing, elapsed },
	};
}

export function scrolled(model: EditorModel, by: Position): EditorModel {
	const { camera } = model;
	return withCamera(model, {
		...camera,
		x: camera.x + by.x / camera.zoom,
		y: camera.y + by.y / camera.zoom,
	});
}

export function magnified(model: EditorModel, factor: number, at?: Position): EditorModel {
	const { camera, viewport } = model;
	return viewport
		? withCamera(model, zoomed(camera, viewport, at ?? middleOf(viewport), factor))
		: model;
}

export const atActualSize = (model: EditorModel) => magnified(model, 1 / model.camera.zoom);

export const fittedToView = (model: EditorModel, props: EditorProps): EditorModel =>
	model.viewport
		? {
				...model,
				camera: fitted(model.present, model.viewport, props),
				followsFit: true,
				easing: null,
			}
		: model;

export function withTool(model: EditorModel, tool: Tool): EditorModel {
	const isDrawing = tool !== "select" && tool !== "hand";
	return {
		...settled(withDraftKept(model)),
		selection: isDrawing ? [] : model.selection,
		tool,
	};
}

export function escaped(model: EditorModel): EditorModel {
	if (model.gesture._tag !== "Idle") return settled(model);
	if (model.tool !== "select") return { ...model, tool: "select" };
	const [id, ...others] = model.selection;
	const group = id === undefined || others.length > 0 ? [] : groupOf(model.present, id);
	return { ...model, selection: group.length > 1 ? group : [] };
}

function travelled(model: EditorModel, from: "future" | "past"): EditorModel {
	const next = from === "past" ? model.past.at(-1) : model.future[0];
	if (!next) return model;
	const moved =
		from === "past"
			? { future: [model.present, ...model.future], past: model.past.slice(0, -1) }
			: { future: model.future.slice(1), past: [...model.past, model.present] };
	return {
		...settled({ ...model, ...moved, present: next, run: null }),
		draft: null,
		selection: model.selection.filter((id) => elementById(next, id)),
	};
}

export const undone = (model: EditorModel) => travelled(model, "past");
export const redone = (model: EditorModel) => travelled(model, "future");

export const restored = (model: EditorModel): EditorModel => ({
	...edited({ ...settled(model), draft: null }, model.original),
	selection: [],
});

function withSelectionInView(model: EditorModel, props: EditorProps): EditorModel {
	const { camera, present, viewport } = model;
	const box = unionOf(
		model.selection.flatMap((id) => {
			const element = elementById(present, id);
			return element ? [drawnBoxOf(element)] : [];
		}),
	);
	if (!box || !viewport) return model;
	const next = revealed(camera, viewport, box, marginOf(props, viewport));
	return next.x === camera.x && next.y === camera.y ? model : withCamera(model, next);
}

export const selecting = (model: EditorModel, selection: readonly string[], props: EditorProps) =>
	withSelectionInView({ ...model, selection }, props);

export const allSelected = (model: EditorModel): EditorModel => ({
	...model,
	selection: reachable(model.present).map(({ id }) => id),
	tool: "select",
});

export function nudged(model: EditorModel, by: Position, props: EditorProps): EditorModel {
	const moved = moveSelection(model.present, model.selection, by);
	return withSelectionInView(edited(model, moved, `move ${model.selection.join(" ")}`), props);
}

export function stretched(model: EditorModel, by: Position): EditorModel {
	const [id, ...others] = model.selection;
	const element = id === undefined ? undefined : elementById(model.present, id);
	if (!element || others.length > 0 || !canResize(element)) return model;
	const next = resizeElement(model.present, element.id, { x: 1, y: 1 }, by, false);
	return edited(model, next, `resize ${id}`);
}

export function deleted(model: EditorModel): EditorModel {
	if (model.selection.length === 0) return model;
	const scene = deleteElements(model.present, new Set(model.selection));
	return { ...edited(settled(model), scene), draft: null, selection: [] };
}

function inserted(
	model: EditorModel,
	fragment: DrawingScene,
	offset: Position,
	from: DrawingScene | undefined,
	isCutPutBack: boolean,
	props: EditorProps,
): EditorModel {
	const { ids, scene } = insertFragment(model.present, fragment, offset, from, isCutPutBack);
	if (ids.length === 0) return model;
	const placed = edited(settled(model), reframed(scene, new Set(ids)));
	const unlocked = ids.filter((id) => !isLocked(elementById(placed.present, id)!));
	return selecting({ ...placed, tool: "select" }, unlocked, props);
}

export function duplicated(model: EditorModel, props: EditorProps): EditorModel {
	if (model.selection.length === 0) return model;
	const { present } = model;
	const fragment = fragmentOf(present, copiedIds(present, new Set(model.selection)));
	return inserted(model, fragment, { x: PASTE_STEP, y: PASTE_STEP }, present, false, props);
}

const middleOfView = (model: EditorModel): Position =>
	model.viewport
		? toDrawing(model.camera, model.viewport, middleOf(model.viewport))
		: { x: 0, y: 0 };

/** Adds copied shapes, a drawing copied in Excalidraw or its file's text, or else the plain words. */
export function pasted(model: EditorModel, text: string, props: EditorProps): EditorModel {
	const { clipboard } = model;
	const middle = middleOfView(model);
	if (clipboard?.text === text) {
		const pastes = clipboard.pastes + 1;
		const next = { ...model, clipboard: { ...clipboard, pastes } };
		const offset = { x: pastes * PASTE_STEP, y: pastes * PASTE_STEP };
		return inserted(next, clipboard.fragment, offset, clipboard.from, isGoneSinceCut(model), props);
	}
	const opened = readDrawing(text);
	if (opened) {
		const { problems, scene } = opened;
		const lost = problemsText(problems);
		const noticed = lost === undefined ? model : withNotice(model, lost, true);
		const box = contentBox(scene);
		if (!box) return withNotice(model, lost ?? "There is nothing to paste.", true);
		const { x, y } = middleOfBox(box);
		const offset = { x: Math.round(middle.x - x), y: Math.round(middle.y - y) };
		return inserted(noticed, scene, offset, undefined, false, props);
	}
	const words = text.replaceAll("\r\n", "\n").replaceAll(/^(?:[ \t]*\n)+|\s+$/gu, "");
	if (words === "") return model;
	if (words.length > LONGEST_PASTED_TEXT)
		return withNotice(model, "That text is too long to paste into a drawing.", true);
	const { id, scene } = createText(model.present, words, middle);
	const placed = edited(settled(model), reframed(scene, new Set([id])));
	return selecting({ ...placed, tool: "select" }, [id], props);
}

/** Puts an opened file in this drawing's place, as one edit that undo takes back. */
export function replacedBy(
	model: EditorModel,
	name: string,
	scene: DrawingScene,
	problems: string | null,
	props: EditorProps,
): EditorModel {
	const kept = settled(withDraftKept(model));
	const next = edited({ ...kept, selection: [], tool: "select" }, scene);
	const opened = `Opened ${name}. Undo brings the last drawing back.`;
	return fittedToView(
		withNotice(next, problems === null ? opened : `${opened} ${problems}`, problems !== null),
		props,
	);
}

const remembering = (
	model: EditorModel,
	text: string,
	ids: ReadonlySet<string>,
	leftByCut: DrawingScene | null,
): EditorModel => ({
	...model,
	clipboard: {
		fragment: fragmentOf(model.present, ids),
		from: model.present,
		leftByCut,
		pastes: 0,
		text,
	},
});

export function copied(model: EditorModel, text: string): EditorModel {
	const { present, selection } = model;
	const ids =
		selection.length > 0
			? copiedIds(present, new Set(selection))
			: new Set(present.elements.map(({ id }) => id));
	return remembering(model, text, ids, null);
}

/** Unlike a copy, a cut also keeps the connectors that go with its shapes. */
export function cut(model: EditorModel, text: string): EditorModel {
	const left = deleted(model);
	const ids = deletedWith(model.present, new Set(model.selection));
	return { ...left, clipboard: remembering(model, text, ids, left.present).clipboard };
}

function isGoneSinceCut({ clipboard, past, present }: EditorModel): boolean {
	if (!clipboard?.leftByCut) return false;
	const { fragment, leftByCut } = clipboard;
	const scenes = [...past, present];
	const lastWithIt = scenes.findLastIndex((scene) =>
		fragment.elements.some(({ id }) => elementById(scene, id)),
	);
	const isCutForgotten = lastWithIt === -1 && past.length === HISTORY_LIMIT;
	return isCutForgotten || scenes.slice(lastWithIt + 1).includes(leftByCut);
}

function connectedBetween(model: EditorModel, sourceId: string, targetId: string): EditorModel {
	const created = createConnector(model.present, sourceId, targetId);
	if (!created) return settled(model);
	return { ...edited(settled(model), created.scene), selection: [created.id], tool: "select" };
}

/** Connects two selected shapes in the order they were selected. */
export function selectionConnected(model: EditorModel): EditorModel {
	const [sourceId, targetId, ...others] = model.selection;
	return sourceId === undefined || targetId === undefined || others.length > 0
		? model
		: connectedBetween(model, sourceId, targetId);
}

export function renaming(model: EditorModel, id: string, props: EditorProps): EditorModel {
	const text = editableText(model.present, id);
	if (text === undefined) return model;
	return selecting({ ...settled(model), draft: { id, text }, tool: "select" }, [id], props);
}

export function withDraftKept(model: EditorModel): EditorModel {
	const { draft, present } = model;
	return draft
		? { ...edited(model, renameElement(present, draft.id, draft.text)), draft: null }
		: model;
}

function placed(
	model: EditorModel,
	shape: NewShape,
	from: Position,
	to: Position,
	props: EditorProps,
) {
	const { id, scene } = createShape(model.present, shape, placedBox(from, to));
	return renaming(edited(settled(model), reframed(scene, new Set([id]))), id, props);
}

/** Places the chosen shape in the middle of the view, for people drawing from the keyboard. */
export function placedInView(model: EditorModel, props: EditorProps): EditorModel {
	const { tool, viewport } = model;
	if (!viewport || tool === "select" || tool === "hand" || tool === "connector") return model;
	const middle = middleOfView(model);
	return placed(model, tool, middle, middle, props);
}

const distance = (a: Position, b: Position) => Math.hypot(a.x - b.x, a.y - b.y);
const reachOf = ({ isTouch }: Pointer) => (isTouch ? REACH.touch : REACH.mouse);
const at = ({ x, y }: Pointer): Position => ({ x, y });

export function pressed(before: EditorModel, pointer: Pointer, props: EditorProps): EditorModel {
	const { viewport } = before;
	if (!viewport) return before;
	const still = before.easing ? withCamera(before, before.camera) : before;
	const kept = withDraftKept(still);
	const fingers = pointer.isTouch ? [...kept.fingers, { id: pointer.id, at: at(pointer) }] : [];
	const model = { ...kept, fingers };
	const { camera, present, tool } = model;
	const [first, second] = fingers;
	if (first && second)
		return { ...model, gesture: Gesture.Pinching({ camera, from: [first.at, second.at] }) };
	const panning = Gesture.Panning({ pointerId: pointer.id, from: at(pointer) });
	const isPan = props.isReadOnly || model.isSpaceHeld || tool === "hand";
	if (pointer.button === 1 || (pointer.button === 0 && isPan))
		return { ...model, gesture: panning };
	if (pointer.button !== 0 || props.isReadOnly) return model;

	const point = toDrawing(camera, viewport, at(pointer));
	const reach = reachOf(pointer) / camera.zoom;
	const drag = { pointerId: pointer.id, from: point, to: point, isMoved: false };
	if (tool === "connector") {
		const shapeId = bindableAt(present, point, reach);
		if (model.gesture._tag === "Connecting" && shapeId !== undefined)
			return connectedBetween(model, model.gesture.sourceId, shapeId);
		return shapeId === undefined
			? withNotice(settled(model), "Start on the shape the connector leaves from.")
			: {
					...model,
					gesture: Gesture.Connecting({ ...drag, isArmed: false, sourceId: shapeId }),
				};
	}
	if (tool !== "select" && tool !== "hand")
		return { ...model, gesture: Gesture.Placing({ ...drag, shape: tool }) };

	const grip = pointer.shift
		? undefined
		: gripAt(present, model.selection, point, camera.zoom, reach);
	if (grip?.type === "edge")
		return {
			...model,
			gesture: Gesture.Resizing({ ...drag, edges: grip.edges, id: grip.id, isShiftHeld: false }),
		};
	if (grip)
		return {
			...model,
			gesture: Gesture.Reconnecting({ ...drag, connectorId: grip.id, end: grip.end }),
		};

	const hit = hitAt(present, point, reach);
	if (!hit)
		return pointer.isTouch
			? { ...model, gesture: panning, selection: [] }
			: {
					...model,
					gesture: Gesture.Sweeping({ ...drag, keep: pointer.shift ? model.selection : [] }),
					selection: pointer.shift ? model.selection : [],
				};
	const isSelected = model.selection.includes(hit.id);
	const group = groupOf(present, hit.id);
	if (pointer.shift) {
		const selection = isSelected
			? model.selection.filter((id) => !group.includes(id))
			: [...model.selection, ...group.filter((id) => !model.selection.includes(id))];
		return { ...model, gesture: Gesture.Idle(), selection };
	}
	const selection = isSelected ? model.selection : group;
	return {
		...model,
		gesture: Gesture.Moving({
			...drag,
			ids: selection,
			labelId: selection.length === 1 ? (hit.labelId ?? null) : null,
			narrowTo: isSelected && selection.length > 1 ? hit.id : null,
		}),
		selection,
	};
}

export function dragged(model: EditorModel, pointer: Pointer): EditorModel {
	const { camera, gesture, viewport } = model;
	if (!viewport) return model;
	if (gesture._tag === "Pinching") {
		const fingers = model.fingers.map((finger) =>
			finger.id === pointer.id ? { ...finger, at: at(pointer) } : finger,
		);
		const [first, second] = fingers;
		if (!first || !second) return model;
		const [from, to] = [gesture.from, [first.at, second.at] as const];
		const centre = ([a, b]: readonly [Position, Position]) => ({
			x: (a.x + b.x) / 2,
			y: (a.y + b.y) / 2,
		});
		const [was, now] = [centre(from), centre(to)];
		const spread = distance(...to) / Math.max(1, distance(...from));
		const scaled = zoomed(gesture.camera, viewport, was, spread);
		return withCamera(
			{ ...model, fingers },
			{
				...scaled,
				x: scaled.x - (now.x - was.x) / scaled.zoom,
				y: scaled.y - (now.y - was.y) / scaled.zoom,
			},
		);
	}
	if (gesture._tag === "Idle") return model;
	const isHovering = gesture._tag === "Connecting" && gesture.isArmed;
	if (!isHovering && gesture.pointerId !== pointer.id) return model;
	if (gesture._tag === "Panning")
		return scrolled(
			{ ...model, gesture: { ...gesture, from: at(pointer) } },
			{ x: gesture.from.x - pointer.x, y: gesture.from.y - pointer.y },
		);
	const to = toDrawing(camera, viewport, at(pointer));
	const slop = (pointer.isTouch ? DRAG_SLOP.touch : DRAG_SLOP.mouse) / camera.zoom;
	const isMoved = gesture.isMoved || distance(gesture.from, to) > slop;
	const next = { ...gesture, isMoved, to };
	return {
		...model,
		gesture: next._tag === "Resizing" ? { ...next, isShiftHeld: pointer.shift } : next,
	};
}

export function released(before: EditorModel, pointer: Pointer, props: EditorProps): EditorModel {
	const model = {
		...dragged(before, pointer),
		fingers: before.fingers.filter(({ id }) => id !== pointer.id),
	};
	const { camera, gesture, present } = model;
	if (gesture._tag === "Idle") return model;
	if (gesture._tag === "Pinching") {
		const [left] = model.fingers;
		return left
			? { ...model, gesture: Gesture.Panning({ from: left.at, pointerId: left.id }) }
			: settled(model);
	}
	if (gesture.pointerId !== pointer.id) return model;
	const reach = reachOf(pointer) / camera.zoom;
	switch (gesture._tag) {
		case "Panning":
			return settled(model);
		case "Moving":
			if (!gesture.isMoved && gesture.narrowTo !== null) {
				const { narrowTo } = gesture;
				const isInside = selectedGroup(present, gesture.ids) !== undefined;
				return {
					...settled(model),
					selection: isInside ? [narrowTo] : groupOf(present, narrowTo),
				};
			}
			return settled(edited(model, withGesture(present, gesture)));
		case "Resizing":
			return settled(edited(model, withGesture(present, gesture)));
		case "Sweeping": {
			const swept = gesture.isMoved
				? enclosedBy(present, spanBetween(gesture.from, gesture.to))
				: [];
			return { ...settled(model), selection: [...new Set([...gesture.keep, ...swept])] };
		}
		case "Placing":
			return placed(model, gesture.shape, gesture.from, gesture.to, props);
		case "Connecting": {
			const targetId = bindableAt(present, gesture.to, reach);
			if (targetId === gesture.sourceId || !gesture.isMoved)
				return { ...model, gesture: { ...gesture, isArmed: true } };
			return targetId === undefined
				? withNotice(settled(model), "Drop the connector on a shape to connect it.")
				: connectedBetween(model, gesture.sourceId, targetId);
		}
		case "Reconnecting": {
			if (!gesture.isMoved) return settled(model);
			const { connectorId, end } = gesture;
			const shapeId = bindableAt(present, gesture.to, reach);
			if (shapeId !== undefined)
				return settled(edited(model, reconnect(present, connectorId, end, shapeId)));
			const arrow = elementById(present, connectorId);
			return arrow && bindingOf(arrow, end)
				? withNotice(settled(model), "Drop the connector's end on a shape.")
				: settled(edited(model, moveArrowEnd(present, connectorId, end, gesture.to)));
		}
	}
}

export function lost(model: EditorModel, pointerId: number): EditorModel {
	return {
		...settled(model),
		fingers: model.fingers.filter(({ id }) => id !== pointerId),
	};
}

export function doublePressed(
	model: EditorModel,
	position: Position,
	props: EditorProps,
): EditorModel {
	const { camera, viewport } = model;
	if (!viewport || model.tool !== "select" || props.isReadOnly) return model;
	const point = toDrawing(camera, viewport, position);
	const hit = hitAt(model.present, point, REACH.mouse / camera.zoom);
	return hit ? renaming(model, hit.id, props) : model;
}
