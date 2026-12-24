import { Schema } from "effect";
import { UiSchema } from "effect/ui";

import { DrawingScene } from "../scene/scene-elements";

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

const Edge = Schema.Literals([-1, 0, 1]);
const Edges = Schema.Struct({ x: Edge, y: Edge });

const Ids = Schema.Array(Schema.String);
const Drag = { pointerId: Schema.Finite, from: Position, to: Position, isMoved: Schema.Boolean };

export const Gesture = UiSchema.TaggedEnum({
	Idle: {},
	Panning: { pointerId: Schema.Finite, from: Position },
	Pinching: { from: Schema.Tuple([Position, Position]), camera: Camera },
	Moving: {
		...Drag,
		ids: Ids,
		labelId: Schema.NullOr(Schema.String),
		narrowTo: Schema.NullOr(Schema.String),
	},
	Sweeping: { ...Drag, keep: Ids },
	Resizing: { ...Drag, id: Schema.String, edges: Edges, isShiftHeld: Schema.Boolean },
	Placing: { ...Drag, shape: Schema.Literals(["rectangle", "ellipse", "diamond"]) },
	Connecting: { ...Drag, sourceId: Schema.String, isArmed: Schema.Boolean },
	Reconnecting: {
		...Drag,
		connectorId: Schema.String,
		end: Schema.Literals(["end", "start"]),
	},
});
export type Gesture = typeof Gesture.Type;

/** The drawing changing in front of the reader, from its old elements to the present ones. */
const Redraw = Schema.Struct({
	arriving: Ids,
	/** Null while the first drawing is drawn. */
	before: Schema.NullOr(DrawingScene),
	elapsed: Schema.Finite,
	leaving: DrawingScene.fields.elements,
});
export interface Redraw extends Schema.Schema.Type<typeof Redraw> {}

/** One open drawing with its edits, history and view. */
export const EditorModel = Schema.Struct({
	camera: Camera,
	clipboard: Schema.NullOr(
		Schema.Struct({
			fragment: DrawingScene,
			from: DrawingScene,
			leftByCut: Schema.NullOr(DrawingScene),
			pastes: Schema.Finite,
			text: Schema.String,
		}),
	),
	draft: Schema.NullOr(Schema.Struct({ id: Schema.String, text: Schema.String })),
	fingers: Schema.Array(Schema.Struct({ id: Schema.Finite, at: Position })),
	followsFit: Schema.Boolean,
	future: Schema.Array(DrawingScene),
	gesture: Gesture,
	isSpaceHeld: Schema.Boolean,
	notice: Schema.NullOr(
		Schema.Struct({ id: Schema.Finite, text: Schema.String, isProblem: Schema.Boolean }),
	),
	original: DrawingScene,
	past: Schema.Array(DrawingScene),
	present: DrawingScene,
	redraw: Schema.NullOr(Redraw),
	/** Names a run of small edits, such as holding an arrow key, that undo takes back at once. */
	run: Schema.NullOr(Schema.String),
	selection: Ids,
	/** The view the editor opened at, while it eases from there to the whole drawing. */
	easing: Schema.NullOr(Schema.Struct({ from: Camera, elapsed: Schema.Finite })),
	tool: Tool,
	viewport: Schema.NullOr(Viewport),
});
export interface EditorModel extends Schema.Schema.Type<typeof EditorModel> {}

export const EditorProps = Schema.Struct({
	/** The canvas element's id, which no other element on the page may have. */
	canvasId: Schema.String,
	/** Read when the editor starts; later edits live in the editor itself unless it follows the scene. */
	scene: DrawingScene,
	/** Whether a changed `scene` takes the drawing's place, for a reader who only watches it. */
	followsScene: Schema.Boolean,
	/** Whether a followed scene is drawn in and its changes shown moving. */
	isAnimated: Schema.Boolean,
	title: Schema.String,
	isDark: Schema.Boolean,
	/** Draws nothing over the drawing but what editing needs. */
	isPlain: Schema.Boolean,
	isReadOnly: Schema.Boolean,
	/** Whether keys, copy and paste work wherever the focus is, or only while it is in the editor. */
	keys: Schema.Literals(["focused", "none", "page"]),
	/** Whether an opened file takes this drawing's place or is handed to the page around it. */
	opensFiles: Schema.Literals(["hand-over", "in-place"]),
	resetLabel: Schema.NullOr(Schema.String),
	/** Something the reader should know about the drawing as it opens. */
	openingNotice: Schema.NullOr(Schema.String),
	/** Where the view starts before it eases to the whole drawing; null shows the whole drawing at once. */
	openingCamera: Schema.NullOr(Camera),
});
export interface EditorProps extends Schema.Schema.Type<typeof EditorProps> {}

export const EditorEvents = UiSchema.TaggedEnum({
	/** The drawing, what is selected or where the view is has changed. */
	Changed: { camera: Camera, isEdited: Schema.Boolean, scene: DrawingScene, selection: Ids },
	/** A drawing file was opened, for the page to show. */
	OpenedDrawing: {
		name: Schema.String,
		problems: Schema.NullOr(Schema.String),
		scene: DrawingScene,
	},
});
export type EditorEvents = typeof EditorEvents.Type;

export const isEdited = ({ original, present }: EditorModel) => present !== original;
