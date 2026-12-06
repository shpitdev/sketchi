import { renameMindmapTopic } from "../families/mindmap/document";
import { renameOrgPerson } from "../families/org-chart/document";
import { renameSequenceLabel } from "../families/sequence/document";
import { type CanonicalDiagramDocument } from "../family";
import { type CanvasInput } from "./input";
import { type DiagramPatchOperation } from "./patch-contract";
import { applyPatchOperation, replaceTextLabelRefs, type LabelRef } from "./patch-operations";

function renameLabel(
	document: CanonicalDiagramDocument,
	ref: LabelRef,
	text: string,
): CanonicalDiagramDocument | undefined {
	switch (document.type) {
		case "mindmap": {
			const spec =
				ref.kind === "node" ? renameMindmapTopic(document.spec, ref.id, text) : undefined;
			return spec && { type: document.type, spec };
		}
		case "org-chart": {
			const spec = ref.kind === "node" ? renameOrgPerson(document.spec, ref.id, text) : undefined;
			return spec && { type: document.type, spec };
		}
		case "sequence": {
			const spec = renameSequenceLabel(document.spec, ref, text);
			return spec && { type: document.type, spec };
		}
		default:
			return undefined;
	}
}

/**
 * The document a patch of only replaceText operations makes, when each one renames labels its
 * family draws from the document: mindmap topics, org-chart names, sequence participants and
 * messages. Undefined for any other patch, which then changes the scene instead.
 */
export function renamedDocument(
	document: CanonicalDiagramDocument,
	scene: CanvasInput,
	operations: readonly DiagramPatchOperation[],
): CanonicalDiagramDocument | undefined {
	// Each operation selects against the scene the earlier ones left, as a scene patch does.
	const working = structuredClone(scene);
	let renamed = document;
	for (const operation of operations) {
		if (operation.op !== "replaceText") return undefined;
		const refs = replaceTextLabelRefs(working, operation);
		if (!refs) return undefined;
		for (const ref of refs) {
			const next = renameLabel(renamed, ref, operation.text);
			if (!next) return undefined;
			renamed = next;
		}
		applyPatchOperation(working, operation);
	}
	return renamed;
}
