import { type CanvasSpec } from "@sketchi/drawing";
import { Result } from "effect";
import { cleanToolString } from "../tool-text";
import { checkMindmapHasBranches, normalizeStyledMindmap } from "../families/mindmap/build";
import { renameMindmapTopic } from "../families/mindmap/document";
import { renderMindmap } from "../families/mindmap/render";
import {
	normalizeOrgChart,
	renameOrgPerson,
	validateOrgChartDiagram,
} from "../families/org-chart/document";
import { renderOrgChartDiagram } from "../families/org-chart/render";
import {
	normalizeSequence,
	renameSequenceLabel,
	validateSequenceDiagram,
} from "../families/sequence/document";
import { renderSequenceDiagram } from "../families/sequence/render";
import { type CanonicalDiagramDocument } from "../family-registry";
import { type CanvasInput } from "../canvas/canvas-input";
import { type DiagramPatchOperation } from "./patch-schemas";
import { labelsMatch, resolveTargets } from "./patch-operations";

interface LabelRef {
	readonly kind: "node" | "edge";
	readonly id: string;
}

type ReplaceText = Extract<DiagramPatchOperation, { op: "replaceText" }>;
type SceneText = Extract<CanvasInput["elements"][number], { type: "text" }>;

/**
 * The element whose label a text draws, or undefined when the text is not that label: an org
 * chart draws a card's name apart from its title line, a sequence a loop's label beside it.
 */
function labelOwnerId(
	type: CanonicalDiagramDocument["type"],
	scene: CanvasInput,
	text: SceneText,
): string | undefined {
	if (type === "org-chart") {
		const name = /^text:(.+):name$/.exec(text.id);
		if (name) return `node:${name[1]}`;
		const card = /^label:(.+)$/.exec(text.id);
		return card && !scene.elements.some((element) => element.id === `text:${card[1]}:name`)
			? text.containerId
			: undefined;
	}
	if (type === "sequence" && !text.containerId) return /^(arrow:.+):label$/.exec(text.id)?.[1];
	return text.containerId;
}

function labelRefs(
	type: CanonicalDiagramDocument["type"],
	scene: CanvasInput,
	operation: ReplaceText,
): LabelRef[] | undefined {
	const targets = resolveTargets(scene, operation.selector);
	const refs: LabelRef[] = [
		...targets.nodes.map((node): LabelRef => ({ kind: "node", id: node.nodeId })),
		...targets.arrows.map((arrow): LabelRef => ({ kind: "edge", id: arrow.edgeId })),
	];
	for (const text of targets.texts) {
		const named =
			(operation.selector.ids ?? []).includes(text.id) ||
			labelsMatch(operation.selector.labels, text.text);
		if (!named) continue;
		const ownerId = labelOwnerId(type, scene, text);
		const owner = scene.elements.find((element) => element.id === ownerId);
		if (owner?.type === "node") refs.push({ kind: "node", id: owner.nodeId });
		else if (owner?.type === "arrow") refs.push({ kind: "edge", id: owner.edgeId });
		else return undefined;
	}
	return refs.length > 0 ? refs : undefined;
}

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

function draw<D, N, C>(
	spec: D,
	normalize: (document: D) => N,
	check: (diagram: N) => Result.Result<C, unknown>,
	render: (diagram: C) => CanvasSpec,
): CanvasInput | undefined {
	const drawn = Result.try(() => {
		const checked = check(normalize(spec));
		return Result.isFailure(checked) ? undefined : render(checked.success);
	});
	return Result.getOrUndefined(drawn);
}

function drawnScene(document: CanonicalDiagramDocument): CanvasInput | undefined {
	switch (document.type) {
		case "mindmap":
			return draw(document.spec, normalizeStyledMindmap, checkMindmapHasBranches, renderMindmap);
		case "org-chart":
			return draw(document.spec, normalizeOrgChart, validateOrgChartDiagram, renderOrgChartDiagram);
		case "sequence":
			return draw(document.spec, normalizeSequence, validateSequenceDiagram, (diagram) =>
				renderSequenceDiagram(diagram),
			);
		default:
			return undefined;
	}
}

/**
 * The document a patch of only replaceText operations makes, when each one renames labels its
 * family draws from the document: mindmap topics, org-chart names, sequence participants and
 * messages. Undefined for any other patch, which then changes the scene instead; so is text the
 * build would clean, since the rebuilt drawing must show exactly the requested text.
 */
export function renamedDocument(
	document: CanonicalDiagramDocument,
	scene: CanvasInput,
	operations: readonly DiagramPatchOperation[],
): CanonicalDiagramDocument | undefined {
	// Each operation selects against what the earlier ones drew, as it would in its own patch.
	let working = scene;
	let renamed = document;
	for (const [index, operation] of operations.entries()) {
		if (operation.op !== "replaceText" || cleanToolString(operation.text) !== operation.text)
			return undefined;
		const refs = labelRefs(document.type, working, operation);
		if (!refs) return undefined;
		for (const ref of refs) {
			const next = renameLabel(renamed, ref, operation.text);
			if (!next) return undefined;
			renamed = next;
		}
		if (index === operations.length - 1) break;
		const drawn = drawnScene(renamed);
		if (!drawn) return undefined;
		working = drawn;
	}
	return renamed;
}
