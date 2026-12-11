import { Effect } from "effect";

import {
	DiagramRecordManifest,
	RECORD_SCHEMA_VERSION,
	type BuiltDiagram,
	type StoredDiagram,
} from "../contracts";
import { formatsFor, storageError } from "./entries";
import type { makeTransactions } from "./transaction";

function editConflict(diagramId: string, revision: number, expectedRevision: number) {
	return storageError(
		"edit_conflict",
		`Diagram "${diagramId}" changed to revision ${String(revision)} while this edit was based on revision ${String(expectedRevision)}.`,
		"Run sketchi show to see the current record, then make the change again if it is still wanted.",
		diagramId,
	);
}

export function replacementConflict(diagramId: string) {
	return storageError(
		"replacement_conflict",
		`Diagram "${diagramId}" changed before the pulled replacement could commit.`,
		"Run sketchi show, verify the current record, and retry the pull if it is still intended.",
		diagramId,
	);
}

export function makeEdit({ transition, writeBuilt }: ReturnType<typeof makeTransactions>) {
	const commitCanonical = (
		diagramId: string,
		diagram: BuiltDiagram,
		expectedRevision: number | undefined,
		conflict: (revision: number, expectedRevision: number) => ReturnType<typeof storageError>,
	) =>
		transition(
			diagramId,
			(current) =>
				Effect.gen(function* () {
					if (expectedRevision !== undefined && current.manifest.revision !== expectedRevision) {
						return yield* conflict(current.manifest.revision, expectedRevision);
					}
					if (current.authority !== "canonical") {
						return yield* storageError(
							"detached_edit",
							`Diagram "${diagramId}" does not have an authoritative canonical document.`,
							"Restore a canonical revision before editing this diagram.",
							diagramId,
						);
					}
					if (diagram.id !== diagramId) {
						return yield* storageError(
							"storage_commit_failed",
							`Edited document id "${diagram.id}" does not match "${diagramId}".`,
							"Keep spec.id equal to the diagram id being edited.",
							diagramId,
						);
					}
					return DiagramRecordManifest.make({
						schemaVersion: RECORD_SCHEMA_VERSION,
						id: diagramId,
						type: diagram.type,
						title: diagram.title,
						revision: current.manifest.revision + 1,
						authority: "canonical",
						formats: formatsFor("canonical"),
					});
				}),
			(stage, _current, manifest) =>
				writeBuilt(stage, diagram).pipe(Effect.as({ manifest, document: diagram.document })),
		).pipe(
			Effect.map((stored): StoredDiagram => ({
				...stored,
				...(diagram.warnings?.length ? { warnings: diagram.warnings } : {}),
			})),
		);

	const edit = Effect.fn("sketchi.cli.storage.edit")(
		(diagramId: string, diagram: BuiltDiagram, expectedRevision?: number) =>
			commitCanonical(diagramId, diagram, expectedRevision, (revision, expected) =>
				editConflict(diagramId, revision, expected),
			),
	);

	const replaceWithCanonical = Effect.fn("sketchi.cli.storage.replaceWithCanonical")(
		(diagramId: string, diagram: BuiltDiagram, expectedRevision: number) =>
			commitCanonical(diagramId, diagram, expectedRevision, () => replacementConflict(diagramId)),
	);

	return { edit, replaceWithCanonical };
}
