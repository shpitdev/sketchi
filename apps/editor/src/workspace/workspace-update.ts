import {
	createConnector,
	createNode,
	deletedWith,
	deleteElements,
	editableText,
	elementById,
	type Fragment,
	fragmentOf,
	insertFragment,
	moveElements,
	type NewShape,
	reconnect,
	reframed,
	renameElement,
	resizeNode,
} from "../drawing/canvas-edits";
import type { EditableCanvas } from "../drawing/editable-canvas";
import {
	elementBox,
	enclosedBy,
	groupOf,
	hitAt,
	nodeAt,
	reachable,
	unionOf,
} from "../drawing/hit-test";
import { FIRST_SAMPLE_ID, sampleCanvas } from "../samples/sample-diagrams";
import { fitted, middleOf, revealed, toDrawing, zoomed } from "./camera";
import { placedBox, spanBetween, withGesture } from "./gesture-edits";
import { gripAt } from "./selection-handles";
import type { Pointer } from "./workspace-messages";
import {
	type Camera,
	type Drawing,
	drawingOf,
	Gesture,
	type Position,
	type Tool,
	type Viewport,
	type WorkspaceModel,
} from "./workspace-model";

const HISTORY_LIMIT = 100;
const PASTE_STEP = 24;
const DRAG_SLOP = { mouse: 3, touch: 8 } as const;
const REACH = { mouse: 8, touch: 18 } as const;

function openedDrawing(sampleId: string, viewport: Viewport | null): Drawing {
	const canvas = sampleCanvas(sampleId);
	return {
		camera: viewport ? fitted(canvas, viewport) : { x: 0, y: 0, zoom: 1 },
		followsFit: true,
		future: [],
		original: canvas,
		past: [],
		present: canvas,
		run: null,
	};
}

export const initialWorkspace = (): WorkspaceModel => ({
	clipboard: null,
	draft: null,
	drawings: { [FIRST_SAMPLE_ID]: openedDrawing(FIRST_SAMPLE_ID, null) },
	fingers: [],
	gesture: Gesture.Idle(),
	inspectorTab: "overview",
	isInspectorOpen: false,
	isSpaceHeld: false,
	notice: null,
	sampleId: FIRST_SAMPLE_ID,
	selection: [],
	tool: "select",
	viewport: null,
});

export const withNotice = (
	model: WorkspaceModel,
	text: string,
	isProblem = false,
): WorkspaceModel => ({
	...model,
	notice: { id: (model.notice?.id ?? 0) + 1, isProblem, text },
});

const withDrawing = (model: WorkspaceModel, drawing: Partial<Drawing>): WorkspaceModel => ({
	...model,
	drawings: { ...model.drawings, [model.sampleId]: { ...drawingOf(model), ...drawing } },
});

const withCamera = (model: WorkspaceModel, camera: Camera) =>
	withDrawing(model, { camera, followsFit: false });

/** Keeps an edit. Edits sharing a `run` undo together. */
function edited(
	model: WorkspaceModel,
	canvas: EditableCanvas,
	run: string | null = null,
): WorkspaceModel {
	const drawing = drawingOf(model);
	if (canvas === drawing.present) return model;
	const continues = run !== null && drawing.run === run;
	return withDrawing(model, {
		future: [],
		past: continues ? drawing.past : [...drawing.past, drawing.present].slice(-HISTORY_LIMIT),
		present: canvas,
		run,
	});
}

const settled = (model: WorkspaceModel): WorkspaceModel => ({
	...model,
	gesture: Gesture.Idle(),
});

export function measured(
	model: WorkspaceModel,
	viewport: Viewport,
	isWide: boolean,
): WorkspaceModel {
	const drawings = Object.fromEntries(
		Object.entries(model.drawings).map(([id, drawing]) => [
			id,
			drawing.followsFit ? { ...drawing, camera: fitted(drawing.present, viewport) } : drawing,
		]),
	);
	const isFirst = model.viewport === null;
	return {
		...model,
		drawings,
		isInspectorOpen: isFirst ? isWide : model.isInspectorOpen,
		viewport,
	};
}

export function scrolled(model: WorkspaceModel, by: Position): WorkspaceModel {
	const { camera } = drawingOf(model);
	return withCamera(model, {
		...camera,
		x: camera.x + by.x / camera.zoom,
		y: camera.y + by.y / camera.zoom,
	});
}

export function magnified(model: WorkspaceModel, factor: number, at?: Position): WorkspaceModel {
	const { viewport } = model;
	if (!viewport) return model;
	const { camera } = drawingOf(model);
	return withCamera(model, zoomed(camera, viewport, at ?? middleOf(viewport), factor));
}

export const atActualSize = (model: WorkspaceModel) =>
	magnified(model, 1 / drawingOf(model).camera.zoom);

export function fittedToView(model: WorkspaceModel): WorkspaceModel {
	if (!model.viewport) return model;
	return withDrawing(model, {
		camera: fitted(drawingOf(model).present, model.viewport),
		followsFit: true,
	});
}

export function withSample(model: WorkspaceModel, sampleId: string): WorkspaceModel {
	if (sampleId === model.sampleId) return model;
	const kept = settled(withDraftKept(model));
	return {
		...kept,
		drawings: {
			...kept.drawings,
			[sampleId]: kept.drawings[sampleId] ?? openedDrawing(sampleId, kept.viewport),
		},
		sampleId,
		selection: [],
	};
}

export function withTool(model: WorkspaceModel, tool: Tool): WorkspaceModel {
	const isDrawing = tool !== "select" && tool !== "hand";
	return {
		...settled(withDraftKept(model)),
		selection: isDrawing ? [] : model.selection,
		tool,
	};
}

export function escaped(model: WorkspaceModel): WorkspaceModel {
	if (model.gesture._tag !== "Idle") return settled(model);
	if (model.tool !== "select") return { ...model, tool: "select" };
	return { ...model, selection: [] };
}

function travelled(model: WorkspaceModel, from: "future" | "past"): WorkspaceModel {
	const drawing = drawingOf(model);
	const next = from === "past" ? drawing.past.at(-1) : drawing.future[0];
	if (!next) return model;
	const moved =
		from === "past"
			? {
					future: [drawing.present, ...drawing.future],
					past: drawing.past.slice(0, -1),
				}
			: { future: drawing.future.slice(1), past: [...drawing.past, drawing.present] };
	return {
		...settled(withDrawing(model, { ...moved, present: next, run: null })),
		draft: null,
		selection: model.selection.filter((id) => elementById(next, id)),
	};
}

export const undone = (model: WorkspaceModel) => travelled(model, "past");
export const redone = (model: WorkspaceModel) => travelled(model, "future");

export function restored(model: WorkspaceModel): WorkspaceModel {
	const next = edited({ ...settled(model), draft: null }, drawingOf(model).original);
	return { ...next, selection: [] };
}

function withSelectionInView(model: WorkspaceModel): WorkspaceModel {
	const { camera, present } = drawingOf(model);
	const box = unionOf(
		model.selection.flatMap((id) => {
			const element = elementById(present, id);
			return element ? [elementBox(element)] : [];
		}),
	);
	if (!box || !model.viewport) return model;
	const next = revealed(camera, model.viewport, box);
	return next.x === camera.x && next.y === camera.y ? model : withCamera(model, next);
}

export const selecting = (model: WorkspaceModel, selection: readonly string[]) =>
	withSelectionInView({ ...model, selection });

export const allSelected = (model: WorkspaceModel): WorkspaceModel => ({
	...model,
	selection: reachable(drawingOf(model).present).map(({ id }) => id),
	tool: "select",
});

export function nudged(model: WorkspaceModel, by: Position): WorkspaceModel {
	const ids = new Set(model.selection);
	const moved = reframed(moveElements(drawingOf(model).present, ids, by), ids);
	return withSelectionInView(edited(model, moved, `move ${model.selection.join(" ")}`));
}

export function stretched(model: WorkspaceModel, by: Position): WorkspaceModel {
	const [id, ...others] = model.selection;
	const { present } = drawingOf(model);
	if (id === undefined || others.length > 0 || elementById(present, id)?.type !== "node")
		return model;
	return edited(model, resizeNode(present, id, { x: 1, y: 1 }, by, false), `resize ${id}`);
}

export function deleted(model: WorkspaceModel): WorkspaceModel {
	if (model.selection.length === 0) return model;
	const canvas = deleteElements(drawingOf(model).present, new Set(model.selection));
	if (canvas.elements.length === 0)
		return withNotice(model, "A drawing keeps at least one element.", true);
	return { ...edited(settled(model), canvas), draft: null, selection: [] };
}

const leftOutText = (count: number) =>
	count === 1
		? "One connector was left out: a shape it joins isn't in this drawing."
		: `${count} connectors were left out: shapes they join aren't in this drawing.`;

function inserted(
	model: WorkspaceModel,
	fragment: Fragment,
	step: number,
	isSameDrawing: boolean,
): WorkspaceModel {
	const { present } = drawingOf(model);
	const icons = { ...fragment.from.icons, ...present.icons };
	const onto = Object.keys(icons).length > 0 ? { ...present, icons } : present;
	const offset = { x: step * PASTE_STEP, y: step * PASTE_STEP };
	const { canvas, ids, leftOut } = insertFragment(onto, fragment, offset, isSameDrawing);
	const noticed = leftOut === 0 ? model : withNotice(model, leftOutText(leftOut), true);
	if (ids.length === 0) return noticed;
	const placed = edited(settled(noticed), reframed(canvas, new Set(ids)));
	return selecting({ ...placed, tool: "select" }, ids);
}

export function duplicated(model: WorkspaceModel): WorkspaceModel {
	if (model.selection.length === 0) return model;
	const fragment = fragmentOf(drawingOf(model).present, new Set(model.selection));
	return inserted(model, fragment, 1, true);
}

export function pasted(model: WorkspaceModel, text: string): WorkspaceModel {
	const { clipboard } = model;
	if (!clipboard || clipboard.text !== text)
		return withNotice(model, "Only shapes copied in this editor can be pasted here.", true);
	const pastes = clipboard.pastes + 1;
	const next = { ...model, clipboard: { ...clipboard, pastes } };
	return inserted(next, clipboard, pastes, clipboard.sampleId === model.sampleId);
}

/** Keeps what a paste here needs. A cut also keeps the connectors that go with its shapes. */
export function rememberingCopy(
	model: WorkspaceModel,
	text: string,
	isCut: boolean,
): WorkspaceModel {
	const { present } = drawingOf(model);
	const selection = new Set(
		model.selection.length > 0 ? model.selection : reachable(present).map(({ id }) => id),
	);
	const fragment = fragmentOf(present, isCut ? deletedWith(present, selection) : selection);
	return {
		...model,
		clipboard: {
			elements: [...fragment.elements],
			from: present,
			pastes: 0,
			sampleId: model.sampleId,
			text,
		},
	};
}

function connectedBetween(
	model: WorkspaceModel,
	sourceId: string,
	targetId: string,
): WorkspaceModel {
	const created = createConnector(drawingOf(model).present, sourceId, targetId);
	if (!created) return settled(model);
	return {
		...edited(settled(model), created.canvas),
		selection: [created.id],
		tool: "select",
	};
}

/** Connects two selected shapes in the order they were selected. */
export function selectionConnected(model: WorkspaceModel): WorkspaceModel {
	const [sourceId, targetId, ...others] = model.selection;
	return sourceId === undefined || targetId === undefined || others.length > 0
		? model
		: connectedBetween(model, sourceId, targetId);
}

export function renaming(model: WorkspaceModel, id: string): WorkspaceModel {
	const text = editableText(drawingOf(model).present, id);
	if (text === undefined) return model;
	return selecting({ ...settled(model), draft: { id, text }, tool: "select" }, [id]);
}

export function withDraftKept(model: WorkspaceModel): WorkspaceModel {
	const { draft } = model;
	if (!draft) return model;
	const { present } = drawingOf(model);
	return { ...edited(model, renameElement(present, draft.id, draft.text)), draft: null };
}

function placed(model: WorkspaceModel, shape: NewShape, from: Position, to: Position) {
	const { canvas, id } = createNode(drawingOf(model).present, shape, placedBox(from, to));
	return renaming(edited(settled(model), reframed(canvas, new Set([id]))), id);
}

/** Places the chosen shape in the middle of the view, for people drawing from the keyboard. */
export function placedInView(model: WorkspaceModel): WorkspaceModel {
	const { tool, viewport } = model;
	if (!viewport || tool === "select" || tool === "hand" || tool === "connector") return model;
	const middle = toDrawing(drawingOf(model).camera, viewport, middleOf(viewport));
	return placed(model, tool, middle, middle);
}

const distance = (a: Position, b: Position) => Math.hypot(a.x - b.x, a.y - b.y);
const reachOf = ({ isTouch }: Pointer) => (isTouch ? REACH.touch : REACH.mouse);
const at = ({ x, y }: Pointer): Position => ({ x, y });

export function pressed(before: WorkspaceModel, pointer: Pointer): WorkspaceModel {
	const { viewport } = before;
	if (!viewport) return before;
	const kept = withDraftKept(before);
	const fingers = pointer.isTouch ? [...kept.fingers, { id: pointer.id, at: at(pointer) }] : [];
	const model = { ...kept, fingers };
	const { camera, present } = drawingOf(model);
	const [first, second] = fingers;
	if (first && second)
		return {
			...model,
			gesture: Gesture.Pinching({ camera, from: [first.at, second.at] }),
		};
	const panning = Gesture.Panning({ pointerId: pointer.id, from: at(pointer), camera });
	if (
		pointer.button === 1 ||
		(pointer.button === 0 && (model.isSpaceHeld || model.tool === "hand"))
	)
		return { ...model, gesture: panning };
	if (pointer.button !== 0) return model;

	const point = toDrawing(camera, viewport, at(pointer));
	const reach = reachOf(pointer) / camera.zoom;
	const drag = { pointerId: pointer.id, from: point, to: point, isMoved: false };
	const { tool } = model;
	if (tool === "connector") {
		const nodeId = nodeAt(present, point, reach);
		if (model.gesture._tag === "Connecting" && nodeId !== undefined)
			return connectedBetween(model, model.gesture.sourceId, nodeId);
		return nodeId === undefined
			? withNotice(settled(model), "Start on the shape the connector leaves from.")
			: {
					...model,
					gesture: Gesture.Connecting({ ...drag, isArmed: false, sourceId: nodeId }),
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
			gesture: Gesture.Resizing({ ...drag, edges: grip.edges, id: grip.id, keepsRatio: false }),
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

export function dragged(model: WorkspaceModel, pointer: Pointer): WorkspaceModel {
	const { gesture, viewport } = model;
	if (!viewport) return model;
	const { camera } = drawingOf(model);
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
		return withCamera(model, {
			...gesture.camera,
			x: gesture.camera.x - (pointer.x - gesture.from.x) / camera.zoom,
			y: gesture.camera.y - (pointer.y - gesture.from.y) / camera.zoom,
		});
	const to = toDrawing(camera, viewport, at(pointer));
	const slop = (pointer.isTouch ? DRAG_SLOP.touch : DRAG_SLOP.mouse) / camera.zoom;
	const isMoved = gesture.isMoved || distance(gesture.from, to) > slop;
	const next = { ...gesture, isMoved, to };
	return {
		...model,
		gesture: next._tag === "Resizing" ? { ...next, keepsRatio: pointer.shift } : next,
	};
}

export function released(before: WorkspaceModel, pointer: Pointer): WorkspaceModel {
	const model = {
		...dragged(before, pointer),
		fingers: before.fingers.filter(({ id }) => id !== pointer.id),
	};
	const { gesture } = model;
	if (gesture._tag === "Idle") return model;
	const { camera, present } = drawingOf(model);
	if (gesture._tag === "Pinching") {
		const [left] = model.fingers;
		return left
			? { ...model, gesture: Gesture.Panning({ camera, from: left.at, pointerId: left.id }) }
			: settled(model);
	}
	if (gesture.pointerId !== pointer.id) return model;
	const reach = reachOf(pointer) / camera.zoom;
	switch (gesture._tag) {
		case "Panning":
			return settled(model);
		case "Moving":
			if (!gesture.isMoved && gesture.narrowTo !== null)
				return { ...settled(model), selection: [gesture.narrowTo] };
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
			return placed(model, gesture.shape, gesture.from, gesture.to);
		case "Connecting": {
			const targetId = nodeAt(present, gesture.to, reach);
			if (targetId === gesture.sourceId || !gesture.isMoved)
				return { ...model, gesture: { ...gesture, isArmed: true } };
			return targetId === undefined
				? withNotice(settled(model), "Drop the connector on a shape to connect it.")
				: connectedBetween(model, gesture.sourceId, targetId);
		}
		case "Reconnecting": {
			if (!gesture.isMoved) return settled(model);
			const nodeId = nodeAt(present, gesture.to, reach);
			return nodeId === undefined
				? withNotice(settled(model), "Drop the connector's end on a shape.")
				: settled(edited(model, reconnect(present, gesture.connectorId, gesture.end, nodeId)));
		}
	}
}

export function lost(model: WorkspaceModel, pointerId: number): WorkspaceModel {
	return {
		...settled(model),
		fingers: model.fingers.filter(({ id }) => id !== pointerId),
	};
}

export function doublePressed(model: WorkspaceModel, position: Position): WorkspaceModel {
	const { viewport } = model;
	if (!viewport || model.tool !== "select") return model;
	const { camera, present } = drawingOf(model);
	const point = toDrawing(camera, viewport, position);
	const hit = hitAt(present, point, REACH.mouse / camera.zoom);
	return hit ? renaming(model, hit.id) : model;
}
