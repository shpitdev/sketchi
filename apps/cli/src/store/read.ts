import { join } from "node:path";

import { Effect } from "effect";

import type { DiagramFormat } from "../contracts";
import { CliExportError } from "../errors";
import { artifactFile, recordPath } from "./entries";
import type { makeLocks } from "./locks";
import type { makeRecordReader } from "./record";
import type { ExportSource, StoreContext } from "./service";

export function makeRead(
	{ fs, root }: StoreContext,
	{ withLock }: ReturnType<typeof makeLocks>,
	{ loadUnlocked }: ReturnType<typeof makeRecordReader>,
) {
	const show = Effect.fn("sketchi.cli.storage.show")((diagramId: string) =>
		withLock(diagramId, loadUnlocked(diagramId), true),
	);

	const readExportSource = Effect.fn("sketchi.cli.storage.readExportSource")(function* (
		diagramId: string,
		format: DiagramFormat,
	) {
		return yield* withLock(
			diagramId,
			Effect.gen(function* () {
				const stored = yield* loadUnlocked(diagramId);
				if (format !== "png" && format !== "svg") {
					if (!stored.manifest.formats.includes(format)) {
						return yield* CliExportError.make({
							code: "format_unavailable",
							message: `Diagram "${diagramId}" has no stored ${format} artifact.`,
							hint: "Edit the diagram to rebuild its local artifacts.",
						});
					}
					const bytes = yield* fs.readBytes(
						join(recordPath(root.path, diagramId), artifactFile(format)),
					);
					return {
						_tag: "StoredArtifact",
						authority: stored.authority,
						bytes,
						revision: stored.manifest.revision,
					} satisfies ExportSource;
				}
				if (stored.authority === "detached") {
					return {
						_tag: "RenderImage",
						format,
						excalidraw: yield* fs.readBytes(
							join(recordPath(root.path, diagramId), artifactFile("excalidraw")),
						),
					} as const;
				}
				for (const renderFormat of ["scene", "excalidraw"] as const) {
					if (!stored.manifest.formats.includes(renderFormat)) {
						return yield* CliExportError.make({
							code: "format_unavailable",
							message: `Diagram "${diagramId}" has no stored ${renderFormat} artifact.`,
							hint: "Edit the diagram to rebuild its local artifacts.",
						});
					}
				}
				const [scene, excalidraw] = yield* Effect.all([
					fs.readBytes(join(recordPath(root.path, diagramId), artifactFile("scene"))),
					fs.readBytes(join(recordPath(root.path, diagramId), artifactFile("excalidraw"))),
				]);
				return { _tag: "RenderImage", format, scene, excalidraw } as const;
			}),
			true,
		);
	});

	return { show, readExportSource };
}
