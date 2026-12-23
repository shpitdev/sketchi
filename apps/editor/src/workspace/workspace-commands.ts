import { copyText } from "@sketchi/ui/lib/browser-actions";
import { Effect, Schema } from "effect";
import { Command, Component } from "effect/ui";
import { Html, HtmlFiles } from "effect/ui/html";

import { WorkspaceMessage } from "./workspace-messages";
import { CopyTarget } from "./workspace-model";

export const InspectorTabs = {
	overview: Html.ref("OverviewTab", "button"),
	document: Html.ref("DocumentTab", "button"),
	scene: Html.ref("SceneTab", "button"),
};

export const CopyText = Command.make(
	"CopyText",
	{ args: { target: CopyTarget, text: Schema.String } },
	({ target, text }) =>
		Effect.tryPromise(() => copyText(text)).pipe(
			Effect.match({
				onFailure: () => WorkspaceMessage.FinishedCopy({ isDone: false, target }),
				onSuccess: () => WorkspaceMessage.FinishedCopy({ isDone: true, target }),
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

export const ExpireCopy = Command.make("ExpireCopy", { mode: "switch" }, () =>
	Effect.sleep("4 seconds").pipe(Effect.as(WorkspaceMessage.ExpiredCopy())),
);
