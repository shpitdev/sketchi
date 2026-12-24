import { IconRecipeSchema } from "@sketchi/drawing";
import { SketchiIcon } from "@sketchi/icon-catalog";
import { copyText } from "@sketchi/ui/lib/browser-actions";
import { Cache, Context, Duration, Effect, Exit, Layer, Queue, Schema, Stream } from "effect";
import { HttpClient } from "effect/http";
import { Command, UiSchema } from "effect/ui";

import { plural } from "../../shared/plural";
import { IconQueryError } from "../browser/query";
import { downloadSvg, svgDataUri, svgToJsxComponent } from "../export/actions";
import { copyDrawing } from "../export/copy-drawing";
import { permanentSvgUrl } from "./permanent-svg-url";

class IconSources extends Context.Service<
	IconSources,
	{ readonly svg: (path: string) => Effect.Effect<string, IconQueryError> }
>()("icons/IconSources") {
	static readonly layer = Layer.effect(
		this,
		Effect.gen(function* () {
			const client = yield* HttpClient.HttpClient;
			const cache = yield* Cache.makeWith(
				Effect.fn("Icons.svg.load")(
					function* (path: string) {
						const response = yield* client.get(path);
						if (response.status < 200 || response.status >= 300)
							return yield* Effect.fail(
								new IconQueryError({ message: `SVG returned HTTP ${response.status}.` }),
							);
						return yield* response.text;
					},
					Effect.catchTag("HttpClientError", ({ message }) =>
						Effect.fail(new IconQueryError({ message })),
					),
				),
				{
					capacity: 300,
					timeToLive: (exit) => (Exit.isFailure(exit) ? Duration.zero : Duration.infinity),
				},
			);
			return { svg: (path) => Cache.get(cache, path) };
		}),
	);
}

class IconExportError extends Schema.TaggedError<
	IconExportError,
	{ readonly brand: unique symbol }
>()("IconExportError", {}) {}

const orExportError = Effect.mapError(() => new IconExportError());
const copy = (text: string) =>
	Effect.tryPromise({ catch: () => new IconExportError(), try: () => copyText(text) });

const DrawnCopy = Schema.Struct({ isNamed: Schema.Boolean, recipe: IconRecipeSchema });

const copyDrawn = (icon: SketchiIcon, { isNamed, recipe }: typeof DrawnCopy.Type) =>
	copyDrawing({ name: icon.name, recipe, slug: icon.slug }, "catalog", isNamed).pipe(orExportError);

export class CopyIcon extends Command.Service<CopyIcon>()("icons/CopyIcon", {
	args: { drawn: Schema.NullOr(DrawnCopy), icon: SketchiIcon },
	success: Schema.Void,
	error: IconExportError,
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			IconSources,
			(sources) =>
				({ drawn, icon }) =>
					drawn
						? copyDrawn(icon, drawn)
						: sources.svg(icon.svgPath).pipe(orExportError, Effect.flatMap(copy)),
		),
	);
}

export const IconDetailAction = Schema.Literals([
	"copy-svg",
	"copy-url",
	"copy-jsx",
	"copy-data-uri",
	"download",
	"copy-excalidraw",
]);
export type IconDetailAction = typeof IconDetailAction.Type;

const DETAIL_NOTICES: Readonly<Record<IconDetailAction, string>> = {
	"copy-data-uri": "data URI copied.",
	"copy-excalidraw": "copied. Paste it into Excalidraw.",
	"copy-jsx": "JSX copied.",
	"copy-svg": "SVG copied.",
	"copy-url": "URL copied.",
	download: "downloaded.",
};

export class ExportIconDetail extends Command.Service<ExportIconDetail>()(
	"icons/ExportIconDetail",
	{
		args: { action: IconDetailAction, drawn: Schema.NullOr(DrawnCopy), icon: SketchiIcon },
		success: Schema.String,
		error: IconExportError,
	},
) {
	static readonly layer = this.toLayer(
		Effect.map(IconSources, (sources) => ({ action, drawn, icon }) => {
			const attempt = <A>(convert: () => A) =>
				Effect.try({ catch: () => new IconExportError(), try: convert });
			const exportSource = (svg: string) => {
				if (action === "download") return attempt(() => downloadSvg(svg, icon.slug));
				if (action === "copy-jsx")
					return Effect.flatMap(
						attempt(() => svgToJsxComponent(svg, icon)),
						copy,
					);
				return copy(action === "copy-data-uri" ? svgDataUri(svg) : svg);
			};
			const run =
				action === "copy-url"
					? copy(permanentSvgUrl(icon.slug))
					: action === "copy-excalidraw"
						? drawn
							? copyDrawn(icon, drawn)
							: Effect.fail(new IconExportError())
						: sources.svg(icon.svgPath).pipe(orExportError, Effect.flatMap(exportSource));
			return Effect.as(run, `${icon.name} ${DETAIL_NOTICES[action]}`);
		}),
	);
}

export const SelectionAction = Schema.Literals(["copy", "zip"]);
export type SelectionAction = typeof SelectionAction.Type;

export const SelectionExportReport = UiSchema.TaggedEnum({
	Loaded: { doneCount: Schema.Number },
	Finished: { notice: Schema.String },
});

export class ExportSelection extends Command.Service<ExportSelection>()("icons/ExportSelection", {
	args: { action: SelectionAction, icons: Schema.Array(SketchiIcon) },
	stream: true,
	success: SelectionExportReport,
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			IconSources,
			(sources) =>
				({ action, icons }) =>
					Stream.callback<typeof SelectionExportReport.Type>((queue) =>
						Effect.gen(function* () {
							let doneCount = 0;
							const files = yield* Effect.forEach(
								icons,
								({ slug, svgPath }) =>
									Effect.map(sources.svg(svgPath), (svg) => {
										doneCount += 1;
										Queue.offerUnsafe(queue, SelectionExportReport.Loaded({ doneCount }));
										return { slug, svg };
									}),
								{ concurrency: 8 },
							);
							const exported = plural(files.length, "SVG", "SVGs");
							if (action === "copy") {
								yield* copy(files.map(({ svg }) => svg).join("\n\n"));
								return `Copied ${exported}.`;
							}
							const { downloadIconZip } = yield* Effect.tryPromise(
								() => import("../export/icon-zip"),
							);
							yield* downloadIconZip(files);
							return `Downloaded ${exported} as a zip.`;
						}).pipe(
							Effect.orElseSucceed(() => "Could not prepare the selected icons. Try again."),
							Effect.flatMap((notice) =>
								Queue.offer(queue, SelectionExportReport.Finished({ notice })),
							),
							Effect.andThen(Queue.end(queue)),
						),
					),
		),
	);
}

export const iconExportsLayer = Layer.mergeAll(
	CopyIcon.layer,
	ExportIconDetail.layer,
	ExportSelection.layer,
).pipe(Layer.provide(IconSources.layer));
