import { Array as Arr } from "effect";
import { type WireframeComponent, WireframeDiagram } from "./wireframe-schemas";

/** Counts and domain nouns shown by generation consumers. */
export function counts(diagram: WireframeDiagram) {
	const count = (components: readonly WireframeComponent[]): number =>
		Arr.reduce(components, 0, (sum, component) => sum + 1 + count(component.children ?? []));
	return {
		nodeCount: Arr.reduce(diagram.screens, 0, (sum, screen) => sum + count(screen.children)),
		nodeNoun: "components",
		edgeCount: diagram.screens.length,
		edgeNoun: diagram.screens.length === 1 ? "screen" : "screens",
	};
}
