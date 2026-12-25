import { DrawingScene } from "@sketchi/editor-surface/scene-editor";
import { Schema } from "effect";

import { SAMPLE_FAMILIES } from "../samples/sample-diagrams";

const SAMPLES = SAMPLE_FAMILIES.flatMap(({ samples }) => samples);
export const FIRST_SAMPLE = SAMPLES[0]!;
export const sampleWithId = (id: string) => SAMPLES.find(({ diagram }) => diagram.id === id);

export const InspectorTab = Schema.Literals(["overview", "document", "scene"]);
export type InspectorTab = typeof InspectorTab.Type;

/** One open drawing: a sample or a file. Its editor keeps the edits, history and view. */
export const OpenDrawing = Schema.Struct({
	isEdited: Schema.Boolean,
	openingNotice: Schema.NullOr(Schema.String),
	opened: DrawingScene,
	present: DrawingScene,
	title: Schema.String,
});
export interface OpenDrawing extends Schema.Schema.Type<typeof OpenDrawing> {}

export const CopyTarget = Schema.Literals(["document", "drawing"]);
export type CopyTarget = typeof CopyTarget.Type;

export const WorkspaceModel = Schema.Struct({
	copy: Schema.NullOr(Schema.Struct({ isDone: Schema.Boolean, target: CopyTarget })),
	/** The sample id or file key of the drawing on screen. */
	drawingId: Schema.String,
	drawings: Schema.Record(Schema.String, OpenDrawing),
	inspectorTab: InspectorTab,
	isInspectorOpen: Schema.Boolean,
});
export interface WorkspaceModel extends Schema.Schema.Type<typeof WorkspaceModel> {}

export const drawingOf = (model: WorkspaceModel): OpenDrawing => {
	const drawing = model.drawings[model.drawingId];
	if (!drawing) throw new Error(`Drawing "${model.drawingId}" is not open.`);
	return drawing;
};

const FILE = "file:";
export const isFile = (id: string) => id.startsWith(FILE);
export const nextFileId = ({ drawings }: WorkspaceModel) =>
	`${FILE}${Object.keys(drawings).filter(isFile).length + 1}`;
