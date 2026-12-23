import { DrawingScene } from "@sketchi/editor-surface/scene-editor";
import { Schema } from "effect";
import { UiSchema } from "effect/ui";

import { CopyTarget, InspectorTab } from "./workspace-model";

export const WorkspaceMessage = UiSchema.TaggedEnum({
	MeasuredWindow: { isWide: Schema.Boolean },
	ChoseDrawing: { id: Schema.String },
	ChangedDrawing: { id: Schema.String, isEdited: Schema.Boolean, scene: DrawingScene },
	OpenedFile: {
		name: Schema.String,
		problems: Schema.NullOr(Schema.String),
		scene: DrawingScene,
	},

	ClickedCopy: { target: CopyTarget },
	FinishedCopy: { isDone: Schema.Boolean, target: CopyTarget },
	ExpiredCopy: {},
	ClickedDownload: {},

	ToggledInspector: {},
	ChoseInspectorTab: { tab: InspectorTab },
});
export type WorkspaceMessage = typeof WorkspaceMessage.Type;
