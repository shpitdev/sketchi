import { useState } from "react";

import { CodeBlock } from "@/components/ai-elements/code-block";
import {
	Tool,
	ToolContent,
	ToolHeader,
	ToolInput,
	ToolOutput,
} from "@/components/ai-elements/tool";
import { buildResultOf, diagramToolCardStatus, type DiagramToolPart } from "./build-result";
import { acceptedErSpec } from "./studio-model-result";
import { BuildResultDetails } from "./surface";

const LIVE_TAIL_LINES = 40;
const LIVE_VISIBLE_LINES = 10;

const CLOSING_LINE = /^\s*[\]}],?$/;

function liveInputTail(
	input: unknown,
	streaming: boolean,
): { readonly clipped: boolean; readonly text: string } {
	const lines = (JSON.stringify(input, null, 2) ?? "").split("\n");
	if (streaming) {
		while (lines.length > 1 && CLOSING_LINE.test(lines.at(-1) ?? "")) lines.pop();
	}
	return {
		clipped: lines.length > LIVE_VISIBLE_LINES,
		text: lines.slice(-LIVE_TAIL_LINES).join("\n"),
	};
}

function LiveToolInput({ input, streaming }: { input: unknown; streaming: boolean }) {
	const { clipped, text } = liveInputTail(input, streaming);
	return (
		<pre className="studio__live-input" data-clipped={clipped || undefined}>
			<code>
				{text}
				{streaming ? <span aria-hidden="true" className="studio__live-caret" /> : null}
			</code>
		</pre>
	);
}

export function DiagramToolCard({
	active,
	attempt,
	part,
}: {
	active: boolean;
	attempt: number;
	part: DiagramToolPart;
}) {
	const result = buildResultOf(part);
	const { stopped, title, writing } = diagramToolCardStatus(part, active);
	const [chosenOpen, setChosenOpen] = useState<boolean>();
	const live = writing && part.input !== undefined;
	const savedSpec = acceptedErSpec(part.type.slice("tool-".length), result);

	return (
		<Tool className="bg-card" onOpenChange={setChosenOpen} open={chosenOpen ?? live}>
			<ToolHeader
				showStatusBadge={false}
				state={part.state}
				stopped={stopped}
				title={title}
				type={part.type}
			/>
			<ToolContent data-auto-collapse={chosenOpen === undefined || undefined}>
				{writing ? (
					live ? (
						<LiveToolInput input={part.input} streaming={part.state === "input-streaming"} />
					) : null
				) : (
					<>
						{result ? <BuildResultDetails pass={attempt} result={result} /> : null}
						{savedSpec ? <ToolInput input={savedSpec} title="Saved diagram" /> : null}
						{part.input === undefined ? null : savedSpec ? (
							<details className="studio__build-disclosure">
								<summary>Original tool call</summary>
								<div className="mt-2 rounded-md bg-muted/50">
									<CodeBlock code={JSON.stringify(part.input, null, 2)} language="json" />
								</div>
							</details>
						) : (
							<ToolInput input={part.input} />
						)}
						{part.state === "output-error" ? (
							<ToolOutput
								errorText="Sketchi couldn’t finish this diagram. Try again, or simplify the request."
								output={undefined}
							/>
						) : null}
					</>
				)}
			</ToolContent>
		</Tool>
	);
}
