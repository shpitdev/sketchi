import { copyText, downloadBlob } from "@sketchi/ui/lib/browser-actions";
import { Effect, Schema } from "effect";
import { Command, Component } from "effect/ui";

import { ExportReport } from "../browser/export-feedback";
import { loadExcalidrawExport } from "../export/copy-drawing";
import { CommunityIconEntry } from "./community-icons";
import { CommunityMessage } from "./community-message";

const announce = (notice: string) =>
	CommunityMessage.FinishedExport({ report: ExportReport.Announced({ notice }) });

export const CopySlug = Command.make(
	"CopySlug",
	{ args: { name: Schema.String, slug: Schema.String } },
	({ name, slug }) =>
		Effect.tryPromise(() => copyText(slug)).pipe(
			Effect.match({
				onFailure: () => announce(`Could not copy ${name}. Try again.`),
				onSuccess: () => announce(`${slug} copied.`),
			}),
		),
);

export const DownloadLibrary = Command.make(
	"DownloadLibrary",
	{
		args: {
			baseName: Schema.String,
			icons: Schema.Array(CommunityIconEntry),
			isNamed: Schema.Boolean,
		},
	},
	({ baseName, icons, isNamed }) =>
		Effect.tryPromise(async () => {
			const { excalidrawLibrary } = await loadExcalidrawExport();
			downloadBlob(
				new Blob(
					[excalidrawLibrary(icons, window.location.origin, "community", { named: isNamed })],
					{ type: "application/vnd.excalidrawlib+json" },
				),
				`${baseName}${isNamed ? "-with-names" : ""}.excalidrawlib`,
			);
		}).pipe(
			Effect.match({
				onFailure: () => announce("Could not prepare the library. Try again."),
				onSuccess: () => Component.noop,
			}),
		),
);
