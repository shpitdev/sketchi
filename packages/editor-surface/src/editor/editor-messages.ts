import { Schema } from "effect";
import { UiSchema } from "effect/ui";

import { Position, Tool, Viewport } from "./editor-model";

const Pointer = Schema.Struct({
	button: Schema.Finite,
	id: Schema.Finite,
	isTouch: Schema.Boolean,
	shift: Schema.Boolean,
	x: Schema.Finite,
	y: Schema.Finite,
});
export interface Pointer extends Schema.Schema.Type<typeof Pointer> {}

export const ImageFormat = Schema.Literals(["png", "svg"]);
export type ImageFormat = typeof ImageFormat.Type;

export const EditorMessage = UiSchema.TaggedEnum({
	MeasuredCanvas: { viewport: Viewport },
	PassedFrame: { milliseconds: Schema.Finite },
	ReceivedScene: {},
	ScrolledCanvas: { by: Position },
	ZoomedCanvas: { at: Position, factor: Schema.Finite },
	ClickedZoom: { factor: Schema.Finite },
	ClickedActualSize: {},
	ClickedFit: {},

	PressedCanvas: { pointer: Pointer },
	MovedPointer: { pointer: Pointer },
	ReleasedPointer: { pointer: Pointer },
	LostPointer: { id: Schema.Finite },
	DoublePressedCanvas: { at: Position },
	HeldSpace: { isHeld: Schema.Boolean },
	PressedEscape: {},

	ChoseTool: { tool: Tool },
	PlacedShape: {},
	ClickedReset: {},
	ClickedUndo: {},
	ClickedRedo: {},

	SelectedAll: {},
	SteppedSelection: { ids: Schema.Array(Schema.String) },
	NudgedSelection: { by: Position },
	StretchedSelection: { by: Position },
	DeletedSelection: {},
	DuplicatedSelection: {},
	ConnectedSelection: {},

	StartedRename: { id: Schema.String },
	UpdatedDraft: { text: Schema.String },
	CommittedDraft: {},
	CancelledDraft: {},

	WroteClipboard: { text: Schema.String, count: Schema.Finite, isCut: Schema.Boolean },
	PastedText: { text: Schema.String },
	PastedNothing: {},
	ClickedCopy: {},
	SucceededCopy: { text: Schema.String },
	FailedCopy: {},

	ClickedOpen: {},
	ChoseFiles: { files: Schema.Array(Schema.File) },
	ReadFile: { name: Schema.String, text: Schema.String },
	FailedFile: { name: Schema.String },
	ClickedDownload: {},
	ClickedImage: { format: ImageFormat },
	FailedImage: {},

	ExpiredNotice: { id: Schema.Finite },
});
export type EditorMessage = typeof EditorMessage.Type;
