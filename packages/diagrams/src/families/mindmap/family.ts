import { mindmapBuild, checkMindmapHasBranches } from "./build";
import { Mindmap, MindmapInputError, counts as mindmapCounts } from "./document";
import { renderMindmap } from "./render";
import { docs as mindmapFamilyDocs } from "./docs";
import { alwaysRenders } from "../../build/family-build-steps";
import { canonicalFamily, family } from "../../build/family-descriptor";

const topicLabels = (topic: {
	readonly label: string;
	readonly children?: readonly { readonly label: string }[] | undefined;
}): string[] => [topic.label, ...(topic.children ?? []).flatMap(topicLabels)];

export const mindmapDescriptor = family({
	operation: "buildMindmap",
	path: "/api/v1/mindmaps/build",
	build: mindmapBuild,
	...canonicalFamily({
		type: "mindmap",
		diagram: Mindmap,
		validate: checkMindmapHasBranches,
		render: alwaysRenders(renderMindmap),
		counts: mindmapCounts,
		validationError: MindmapInputError,
		toSpec: (diagram) => ({
			id: diagram.id,
			title: diagram.title,
			root: diagram.root,
			layout: { direction: diagram.layout.direction === "RL" ? ("RL" as const) : ("LR" as const) },
			style: diagram.style,
		}),
	}),
	docs: mindmapFamilyDocs,
	toolLabels: (spec) => topicLabels(spec.root),
});
