import type { ClassDiagram } from "./class-schemas";

/** Counts and domain nouns shown by generation consumers. */
export function counts(diagram: ClassDiagram) {
	return {
		nodeCount: diagram.classes.length,
		nodeNoun: "classes",
		edgeCount: diagram.relationships.length,
		edgeNoun: "relationships",
	};
}
