import { Schema } from "effect";
import { UiSchema } from "effect/ui";

import { EditableCanvas, EditableElement } from "../drawing/editable-canvas";

export const Position = Schema.Struct({ x: Schema.Finite, y: Schema.Finite });
export interface Position extends Schema.Schema.Type<typeof Position> {}

/** The drawing point at the canvas's top left corner, and how far it is magnified. */
export const Camera = Schema.Struct({ x: Schema.Finite, y: Schema.Finite, zoom: Schema.Finite });
export interface Camera extends Schema.Schema.Type<typeof Camera> {}

export const Viewport = Schema.Struct({
	x: Schema.Finite,
	y: Schema.Finite,
	width: Schema.Finite,
	height: Schema.Finite,
});
export interface Viewport extends Schema.Schema.Type<typeof Viewport> {}

export const Tool = Schema.Literals([
	"select",
	"hand",
	"rectangle",
	"ellipse",
	"diamond",
	"connector",
]);
export type Tool = typeof Tool.Type;

/** One sample with its edits, history and view, kept while other samples are open. */
export const Drawing = Schema.Struct({
	camera: Camera,
	followsFit: Schema.Boolean,
	future: Schema.Array(EditableCanvas),
	original: EditableCanvas,
	past: Schema.Array(EditableCanvas),
	present: EditableCanvas,
	/** Names a run of small edits, such as holding an arrow key, that undo takes back at once. */
	run: Schema.NullOr(Schema.String),
});
export interface Drawing extends Schema.Schema.Type<typeof Drawing> {}

const Edge = Schema.Literals([-1, 0, 1]);
const Edges = Schema.Struct({ x: Edge, y: Edge });

const Ids = Schema.Array(Schema.String);
const Drag = { pointerId: Schema.Finite, from: Position, to: Position, isMoved: Schema.Boolean };

export const Gesture = UiSchema.TaggedEnum({
	Idle: {},
	Panning: { pointerId: Schema.Finite, from: Position, camera: Camera },
	Pinching: { from: Schema.Tuple([Position, Position]), camera: Camera },
	Moving: {
		...Drag,
		ids: Ids,
		labelId: Schema.NullOr(Schema.String),
		narrowTo: Schema.NullOr(Schema.String),
	},
	Sweeping: { ...Drag, keep: Ids },
	Resizing: { ...Drag, id: Schema.String, edges: Edges, keepsRatio: Schema.Boolean },
	Placing: { ...Drag, shape: Schema.Literals(["rectangle", "ellipse", "diamond"]) },
	Connecting: { ...Drag, sourceId: Schema.String, isArmed: Schema.Boolean },
	Reconnecting: {
		...Drag,
		connectorId: Schema.String,
		end: Schema.Literals(["source", "target"]),
	},
});
export type Gesture = typeof Gesture.Type;

export const InspectorTab = Schema.Literals(["overview", "document", "scene"]);
export type InspectorTab = typeof InspectorTab.Type;

export const WorkspaceModel = Schema.Struct({
	clipboard: Schema.NullOr(
		Schema.Struct({
			elements: Schema.Array(EditableElement),
			from: EditableCanvas,
			pastes: Schema.Finite,
			sampleId: Schema.String,
			text: Schema.String,
		}),
	),
	draft: Schema.NullOr(Schema.Struct({ id: Schema.String, text: Schema.String })),
	drawings: Schema.Record(Schema.String, Drawing),
	fingers: Schema.Array(Schema.Struct({ id: Schema.Finite, at: Position })),
	gesture: Gesture,
	inspectorTab: InspectorTab,
	isInspectorOpen: Schema.Boolean,
	isSpaceHeld: Schema.Boolean,
	notice: Schema.NullOr(
		Schema.Struct({ id: Schema.Finite, text: Schema.String, isProblem: Schema.Boolean }),
	),
	sampleId: Schema.String,
	selection: Ids,
	tool: Tool,
	viewport: Schema.NullOr(Viewport),
});
export interface WorkspaceModel extends Schema.Schema.Type<typeof WorkspaceModel> {}

export const drawingOf = (model: WorkspaceModel): Drawing => {
	const drawing = model.drawings[model.sampleId];
	if (!drawing) throw new Error(`Sample "${model.sampleId}" is not open.`);
	return drawing;
};

export const isEdited = (drawing: Drawing) => drawing.present !== drawing.original;
