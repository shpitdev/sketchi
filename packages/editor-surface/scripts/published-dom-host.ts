import { Effect } from "effect";
import { storedFlowchart } from "./order-flow";
import { openDrawing } from "./readme-dom-editor";

void Effect.runPromise(storedFlowchart).then(({ scene }) => {
	const root = document.getElementById("root");
	const changes = document.querySelector("output");
	if (!root || !changes) throw new Error("Missing editor host root.");
	openDrawing(root, scene, ({ elements }) => {
		changes.textContent = `${elements.length} elements`;
	});
});
