import { Schema } from "effect";
import { UiSchema } from "effect/ui";

import { ExportReport } from "../browser/export-feedback";

export const CommunityDetailAction = Schema.Literals(["copy-excalidraw", "copy-slug", "download"]);
export type CommunityDetailAction = typeof CommunityDetailAction.Type;

export const CommunityMessage = UiSchema.TaggedEnum({
	ChangedSearch: { search: Schema.String },
	ClickedClearSearch: {},
	NearedEnd: {},
	ClickedRetry: {},
	ClickedCopy: { slug: Schema.String },
	ClickedDownloadAll: {},
	OpenedDetail: { slug: Schema.String },
	ClosedDetail: {},
	ClickedDetailAction: { action: CommunityDetailAction },
	FinishedExport: { report: ExportReport },
});
export type CommunityMessage = typeof CommunityMessage.Type;
