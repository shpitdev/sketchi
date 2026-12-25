import { Effect } from "effect";
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { storedFlowchart } from "./order-flow";
import { FlowchartEditor } from "./readme-flowchart-editor";

function App({ spec, scene }: Effect.Success<typeof storedFlowchart>) {
	const [changes, setChanges] = useState<string>();
	return (
		<main style={{ maxWidth: 918, margin: "32px auto", padding: "0 16px" }}>
			<h1>Order flow</h1>
			<FlowchartEditor
				scene={scene}
				flowchart={spec}
				onEdits={(changes) => setChanges(JSON.stringify(changes))}
			/>
			<output aria-label="Flowchart changes" style={{ overflowWrap: "anywhere" }}>
				{changes}
			</output>
		</main>
	);
}

void Effect.runPromise(storedFlowchart).then((stored) => {
	const root = document.getElementById("root");
	if (!root) throw new Error("Missing editor host root.");
	createRoot(root).render(<App {...stored} />);
});
