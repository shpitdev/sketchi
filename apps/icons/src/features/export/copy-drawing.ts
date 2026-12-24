import { IconRecipeSchema } from "@sketchi/drawing";
import { copyText } from "@sketchi/ui/lib/browser-actions";
import { Effect, Schema } from "effect";
import { Command, Mount } from "effect/ui";

import { ExportReport } from "../browser/export-feedback";
import type { DrawingOrigin, ExportedDrawing } from "./excalidraw-export";

export const loadExcalidrawExport = () => import("./excalidraw-export");

/** The clipboard write starts inside the click and waits there for the export code to load. */
export const copyDrawing = (icon: ExportedDrawing, origin: DrawingOrigin, isNamed: boolean) =>
	Effect.tryPromise(() =>
		copyText(
			loadExcalidrawExport().then(({ excalidrawClipboard }) =>
				excalidrawClipboard(icon, origin, { named: isNamed }),
			),
		),
	);

export const CopyDrawing = Command.make(
	"CopyDrawing",
	{
		args: {
			icon: Schema.Struct({
				name: Schema.String,
				recipe: IconRecipeSchema,
				slug: Schema.String,
			}),
			isNamed: Schema.Boolean,
			origin: Schema.Literals(["catalog", "community"]),
		},
		mode: "switch",
	},
	({ icon, isNamed, origin }) =>
		copyDrawing(icon, origin, isNamed).pipe(
			Effect.match({
				onFailure: () =>
					ExportReport.Announced({
						notice: `Could not copy ${icon.name}. Try again.`,
					}),
				onSuccess: () =>
					ExportReport.Copied({
						notice: `${icon.name} copied. Paste it into Excalidraw.`,
						slug: icon.slug,
					}),
			}),
		),
);

/** Loads the export code as the reader first points at the page, before they can ask for a copy. */
export const PreloadExportOnUse = Mount.make("PreloadExportOnUse", {}, (node: Element) =>
	Effect.callback<never>((_, signal) => {
		const preload = () => {
			loadExcalidrawExport().catch(() => undefined);
		};
		for (const use of ["focusin", "pointerover"])
			node.addEventListener(use, preload, { once: true, signal });
	}),
);
