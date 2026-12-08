import type { ClassDiagram } from "./class-schemas";

export function counts(diagram: ClassDiagram) {
	return {
		nodeCount: diagram.classes.length,
		nodeNoun: "classes",
		edgeCount: diagram.relationships.length,
		edgeNoun: "relationships",
	};
}
