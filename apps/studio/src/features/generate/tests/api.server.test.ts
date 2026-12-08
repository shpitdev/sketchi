import { CanvasSpec } from "@sketchi/drawing";
import {
	DIAGRAM_TYPES,
	type DiagramTypeValue,
	familyForType,
} from "@sketchi/diagrams/family-registry";

import {
	type CloudflareAiGateway,
	type CloudflareAiGatewayProvider,
} from "@sketchi/cloudflare/ai-gateway";
import { scenarioFlowchartDocument } from "@sketchi/diagram-scenarios";

import {
	FlowchartDiagram,
	FLOWCHART_MAX_NODES,
} from "@sketchi/diagrams/families/flowchart/document/diagram-schemas";
import { chartFixture } from "@sketchi/diagrams/families/chart/sample-chart";
import { classFixture } from "@sketchi/diagrams/families/class/document/sample-class-diagram";
import { erFixture } from "@sketchi/diagrams/families/er/sample-er";
import { flowchartFixture } from "@sketchi/diagrams/families/flowchart/document/sample-flowchart";
import { ganttFixture } from "@sketchi/diagrams/families/gantt/sample-gantt";
import { journeyFixture } from "@sketchi/diagrams/families/journey/sample-journey";
import { mindmapFixture } from "@sketchi/diagrams/families/mindmap/sample-mindmap";
import { orgChartFixture } from "@sketchi/diagrams/families/org-chart/sample-org-chart";
import { quadrantFixture } from "@sketchi/diagrams/families/quadrant/sample-quadrant";
import { sequenceFixture } from "@sketchi/diagrams/families/sequence/sample-sequence";
import { stateMachineFixture } from "@sketchi/diagrams/families/state-machine/sample-state-machine";
import { timelineFixture } from "@sketchi/diagrams/families/timeline/sample-timeline";
import { vennFixture } from "@sketchi/diagrams/families/venn/sample-venn";
import { wireframeFixture } from "@sketchi/diagrams/families/wireframe/document/sample-wireframe";
import { ExcalidrawFile } from "@sketchi/drawing/excalidraw";
import { Schema } from "effect";
import { describe, expect, it } from "vitest";

import { type StudioEnv } from "../../../server/studio-env.server";
import { runStudioEffect } from "../../../server/runtime.server";
import { MemoryStudioObjectBucket } from "../../projects/tests/memory-bucket";
import { serveDiagramsApi } from "../../build/http.server";

const flowchartAnswer = {
	id: "generated-release-flow",
	title: "Generated release flow",
	type: "flowchart",
	nodes: {
		start: "Change proposed",
		review: "Review evidence",
		decision: "Evidence complete?",
		approve: "Approve release",
		revise: "Request revision",
		end: "Release recorded",
	},
	edges: [
		["start", "review"],
		["review", "decision"],
		["decision", "approve", "Complete"],
		["decision", "revise", "Incomplete"],
		["approve", "end"],
		["revise", "end"],
	],
};

// Three stages exercise the middle-column label background that broke CLI scene decoding (#628).
const sankeyAnswer = {
	id: "hiring-flow",
	title: "Hiring funnel",
	type: "sankey",
	nodes: [
		{ id: "applied", label: "Applied" },
		{ id: "screened", label: "Screened" },
		{ id: "hired", label: "Hired" },
	],
	links: [
		{ source: "applied", target: "screened", value: 40 },
		{ source: "screened", target: "hired", value: 40 },
	],
};

const answers: Readonly<Record<DiagramTypeValue, Readonly<Record<string, unknown>>>> = {
	flowchart: flowchartFixture,
	mindmap: mindmapFixture,
	sequence: sequenceFixture,
	timeline: timelineFixture,
	chart: chartFixture,
	"state-machine": stateMachineFixture,
	gantt: ganttFixture,
	er: erFixture,
	class: classFixture,
	"org-chart": orgChartFixture,
	venn: vennFixture,
	journey: journeyFixture,
	sankey: sankeyAnswer,
	wireframe: wireframeFixture,
	quadrant: quadrantFixture,
};

function generationText(diagram: Readonly<Record<string, unknown>>): string {
	const { title, type, ...diagramWithoutTitle } = diagram;
	if (type === "flowchart" && Array.isArray(diagram["nodes"])) {
		const { title: documentTitle, ...document } = scenarioFlowchartDocument(
			Schema.decodeUnknownSync(FlowchartDiagram)(diagram),
		);
		return JSON.stringify({ title: documentTitle, diagram: { type, ...document } });
	}
	return JSON.stringify({
		title,
		diagram: { ...diagramWithoutTitle, type },
	});
}

function fakeAiGateway(
	text: string,
	observeRun?: (...args: Parameters<CloudflareAiGateway["run"]>) => void,
	completion: { readonly finishReason?: string; readonly usage?: unknown } = {},
): CloudflareAiGatewayProvider {
	return {
		gateway: () => ({
			run: (input, options) => {
				observeRun?.(input, options);
				return Promise.resolve(
					new Response(
						JSON.stringify({
							choices: [
								{
									finish_reason: completion.finishReason ?? "stop",
									index: 0,
									message: { content: text, role: "assistant" },
								},
							],
							created: 1,
							id: "chatcmpl-test",
							model: "gemini-3.1-flash-lite",
							...(completion.usage ? { usage: completion.usage } : {}),
						}),
						{ status: 200, headers: { "content-type": "application/json" } },
					),
				);
			},
		}),
	};
}

function testBoundary(env: StudioEnv, request: Request) {
	return {
		env,
		request,
		platform: {
			waitUntilPromise: (promise: Promise<unknown>) => {
				void promise;
			},
		},
	};
}

function generateRequest(env: StudioEnv, body: unknown): Promise<Response> {
	const request = new Request("https://playground.sketchi.app/api/v1/generate", {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify(body),
	});
	return runStudioEffect(serveDiagramsApi(request), testBoundary(env, request));
}

// The published CLI decodes a 200 with exactly these schemas (apps/cli/src/generation.ts), and
// installed versions cannot be patched, so a response that fails them is a broken generate.
describe("generate responses installed CLIs can decode", () => {
	it.each(DIAGRAM_TYPES)("accepts and decodes %s", async (type) => {
		const family = familyForType(type);
		const diagram = { ...answers[type] };
		const response = await generateRequest(
			{
				SKETCHI_ARTIFACTS: new MemoryStudioObjectBucket(),
				AI: fakeAiGateway(generationText(diagram)),
			},
			{ prompt: "Draw it", type },
		);
		const body = (await response.json()) as {
			readonly ok: boolean;
			readonly diagram?: {
				readonly document: { readonly spec: unknown };
				readonly excalidraw: unknown;
				readonly scene: unknown;
			};
		};
		expect(response.status, JSON.stringify(body)).toBe(200);
		expect(body.ok).toBe(true);
		expect(() => Schema.decodeUnknownSync(CanvasSpec)(body.diagram?.scene)).not.toThrow();
		expect(() => Schema.decodeUnknownSync(ExcalidrawFile)(body.diagram?.excalidraw)).not.toThrow();
		expect(() => Schema.decodeUnknownSync(family.spec)(body.diagram?.document.spec)).not.toThrow();
	});
});

describe("public generate endpoint", () => {
	it("reports the output limit without another model call", async () => {
		const runs: unknown[] = [];
		const env: StudioEnv = {
			SKETCHI_ARTIFACTS: new MemoryStudioObjectBucket(),
			AI: fakeAiGateway(
				'{"title":"Release","diagram":{"type":"flowchart"',
				(input) => runs.push(input),
				{
					finishReason: "length",
				},
			),
		};
		const response = await generateRequest(env, { prompt: "Map a flow", type: "flowchart" });

		expect(response.status).toBe(413);
		expect(runs).toHaveLength(1);
		expect(await response.json()).toMatchObject({
			ok: false,
			status: "limit_exceeded",
			issues: [{ code: "output_limit_exceeded" }],
		});
	});

	it("refuses an oversized flowchart without another model call", async () => {
		const runs: unknown[] = [];
		const steps = FLOWCHART_MAX_NODES + 1;
		const oversized = {
			id: "oversized",
			title: "Oversized",
			type: "flowchart",
			nodes: Object.fromEntries(
				Array.from({ length: steps }, (_, index) => [`n${index}`, `Step ${index}`]),
			),
			edges: Array.from({ length: steps - 1 }, (_, index) => [`n${index}`, `n${index + 1}`]),
		};
		const env: StudioEnv = {
			SKETCHI_ARTIFACTS: new MemoryStudioObjectBucket(),
			AI: fakeAiGateway(generationText(oversized), (input) => runs.push(input)),
		};
		const response = await generateRequest(env, { prompt: "Map a long flow", type: "flowchart" });

		expect(response.status).toBe(413);
		expect(runs).toHaveLength(1);
		expect(await response.json()).toMatchObject({
			status: "limit_exceeded",
			issues: [{ code: "diagram_too_large" }],
		});
	});

	it("reports a generated mindmap's size limit without another model call", async () => {
		const wide = JSON.stringify({
			title: "Every idea",
			diagram: {
				type: "mindmap",
				id: "every-idea",
				root: {
					label: "Ideas",
					children: Array.from({ length: 210 }, (_, index) => ({
						label: `Idea ${index + 1}`,
						children: [],
					})),
				},
			},
		});
		let modelCalls = 0;
		const env: StudioEnv = {
			SKETCHI_ARTIFACTS: new MemoryStudioObjectBucket(),
			AI: fakeAiGateway(wide, () => {
				modelCalls++;
			}),
		};
		const response = await generateRequest(env, { prompt: "Map every idea", type: "mindmap" });

		expect(response.status).toBe(413);
		expect(modelCalls).toBe(1);
		expect(await response.json()).toMatchObject({
			status: "limit_exceeded",
			issues: [
				{
					code: "diagram_too_large",
					stage: "generation",
					message: "Mindmap exceeds the supported maximum of 200 topic slots.",
				},
			],
		});
	});
});

describe("revising a stored diagram", () => {
	it("rejects a base that is not a valid document before calling the model", async () => {
		let called = false;
		const env: StudioEnv = {
			SKETCHI_ARTIFACTS: new MemoryStudioObjectBucket(),
			AI: fakeAiGateway(generationText(flowchartAnswer), () => {
				called = true;
			}),
		};
		const response = await generateRequest(env, {
			prompt: "Add a step",
			base: { type: "flowchart", spec: { title: "No nodes" } },
		});

		expect(response.status).toBe(400);
		expect(called).toBe(false);
		const body = (await response.json()) as { issues: Array<{ code: string }> };
		expect(body.issues.map((entry) => entry.code)).toEqual(["invalid_base"]);
	});
});
