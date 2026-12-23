import { Schema } from "effect";
import { UiSchema } from "effect/ui";

import { InspectorTab, Position, Tool, Viewport } from "./workspace-model";

const Pointer = Schema.Struct({
	button: Schema.Finite,
	id: Schema.Finite,
	isTouch: Schema.Boolean,
	shift: Schema.Boolean,
	x: Schema.Finite,
	y: Schema.Finite,
});
export interface Pointer extends Schema.Schema.Type<typeof Pointer> {}

export const WorkspaceMessage = UiSchema.TaggedEnum({
	MeasuredCanvas: { viewport: Viewport, isWide: Schema.Boolean },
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
	ChoseSample: { id: Schema.String },
	ClickedReset: {},
	ClickedUndo: {},
	ClickedRedo: {},

	SelectedAll: {},
	SteppedSelection: { id: Schema.String },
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
	ClickedCopy: { isWholeDrawing: Schema.Boolean },
	ClickedCopyDocument: {},
	SucceededCopy: { text: Schema.String },
	FailedCopy: {},
	ClickedDownload: {},

	ToggledInspector: {},
	ChoseInspectorTab: { tab: InspectorTab },
	ExpiredNotice: { id: Schema.Finite },
});
export type WorkspaceMessage = typeof WorkspaceMessage.Type;
