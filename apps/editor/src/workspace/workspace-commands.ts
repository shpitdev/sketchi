import { copyText } from "@sketchi/ui/lib/browser-actions";
import { Effect, Schema } from "effect";
import { Command, Component } from "effect/ui";
import { Html, HtmlFiles } from "effect/ui/html";

import { WorkspaceMessage } from "./workspace-messages";

export const CanvasRegion = Html.ref("CanvasRegion", "div");
export const RenameField = Html.ref("RenameField", "textarea");

export const InspectorTabs = {
	overview: Html.ref("OverviewTab", "button"),
	document: Html.ref("DocumentTab", "button"),
	scene: Html.ref("SceneTab", "button"),
};

export const CopyText = Command.make(
	"CopyText",
	{ args: { done: Schema.String, text: Schema.String } },
	({ done, text }) =>
		Effect.tryPromise(() => copyText(text)).pipe(
			Effect.match({
				onFailure: () => WorkspaceMessage.FailedCopy(),
				onSuccess: () => WorkspaceMessage.SucceededCopy({ text: done }),
			}),
		),
);

export const DownloadFile = Command.make(
	"DownloadFile",
	{ args: { name: Schema.String, text: Schema.String } },
	({ name, text }) =>
		HtmlFiles.download(new File([text], name, { type: "application/vnd.excalidraw+json" })).pipe(
			Effect.as(Component.noop),
		),
);

export const ExpireNotice = Command.make(
	"ExpireNotice",
	{ args: { id: Schema.Finite }, mode: "switch" },
	({ id }) => Effect.sleep("5 seconds").pipe(Effect.as(WorkspaceMessage.ExpiredNotice({ id }))),
);
