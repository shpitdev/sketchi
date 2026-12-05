import { convertSceneToExcalidraw } from "@sketchi/drawing/excalidraw";
import { mindmapTopics } from "@sketchi/diagrams/families/mindmap/index";
import { type StudioBuildResult } from "./build-result";
import { DrawingEditor } from "@sketchi/editor-surface";
import { useHydrated } from "@tanstack/react-router";
import { type ChatStatus, type ChatMessage } from "@/features/chat/chat-message";
import { type RefObject } from "react";

import {
	PromptInput,
	PromptInputBody,
	PromptInputFooter,
	type PromptInputProps,
	PromptInputSubmit,
	PromptInputTextarea,
} from "@/components/ai-elements/prompt-input";
import { IconActionBar, IconLink, IconRouteLink } from "@/components/icon-action";
import { Suggestion } from "@/components/ai-elements/suggestion";

import { type ArtifactFileUrls } from "@/features/artifacts/artifact-view-client";
import { DEPLOY_PIPELINE_SCENE } from "./deploy-pipeline-sample";

/** Each chip shows a short label and sends the full prompt. */
/** The sample never changes, so it is converted once. */
const DEPLOY_PIPELINE_DRAWING = convertSceneToExcalidraw(DEPLOY_PIPELINE_SCENE);

const STARTERS = [
	{
		label: "AWS architecture",
		prompt:
			"Draw our AWS architecture with the VPC and its subnets as boxes: Route 53 and CloudFront in front, an ALB in the public subnet, ECS Fargate services, RDS Postgres and ElastiCache Redis in the private subnet, and S3 for uploads.",
	},
	{
		label: "Data platform",
		prompt:
			"Map our data platform: Fivetran loads Salesforce and Postgres into Snowflake, dbt models build the marts, Airflow schedules the runs, and Tableau dashboards read the marts.",
	},
	{
		label: "Palantir Foundry",
		prompt:
			"Show how a supply chain team uses Palantir Foundry: ERP and IoT feeds land in Pipeline Builder, become objects in the Ontology, and power a Workshop app and an AIP agent that flags late shipments.",
	},
	{
		label: "Stripe checkout",
		prompt:
			"Sequence diagram of checkout with Stripe: the browser posts the cart to our API, the API creates a PaymentIntent in Stripe, Stripe sends a payment_intent.succeeded webhook, and the API saves the order in Postgres and emails a receipt through SendGrid.",
	},
	{
		label: "Launch Gantt",
		prompt:
			"Gantt chart for launching a mobile app in 10 weeks from March 2: design, iOS and Android builds in parallel, the backend API, beta testing, App Store review, and launch day.",
	},
	{
		label: "Revenue Sankey",
		prompt:
			"Sankey of where our $12M ARR goes: $4.8M salaries, $2.4M cloud, $1.8M sales and marketing, $1.2M G&A and $1.8M profit, with cloud split into $1.4M compute, $0.6M storage and $0.4M data transfer.",
	},
];

export interface ReadyStudioArtifact {
	artifactId: string;
	urls: ArtifactFileUrls;
}

export function ArtifactActions({ artifact }: { artifact: ReadyStudioArtifact }) {
	return (
		<div className="studio__artifact-actions">
			<IconActionBar aria-label="Diagram actions">
				<IconRouteLink
					icon="open"
					label="View diagram"
					params={{ artifactId: artifact.artifactId }}
					showLabel
					to="/artifacts/$artifactId"
				/>
				<IconRouteLink
					icon="edit"
					label="Edit diagram"
					params={{ artifactId: artifact.artifactId }}
					showLabel
					to="/artifacts/$artifactId/edit"
				/>
				<IconLink
					download={`${artifact.artifactId}.json`}
					href={artifact.urls.scene}
					icon="scene"
					label="Download JSON"
					showLabel
				/>
				<IconLink
					download={`${artifact.artifactId}.excalidraw`}
					href={artifact.urls.drawing}
					icon="drawing"
					label="Download Excalidraw"
					showLabel
				/>
			</IconActionBar>
			<p className="studio__note">Anyone with the link can view it · not tied to an account</p>
		</div>
	);
}

function resultSummary(result: StudioBuildResult): {
	connectionCount?: number;
	itemCount?: number;
	score?: number;
} {
	const spec = result.normalizedSpec;
	// Timeline events and chart values sit on axes, and wireframe components on screens; they have no connections to count.
	const unconnected =
		spec !== undefined && ("events" in spec || "categories" in spec || "screens" in spec);
	if (result.quality) {
		return {
			...(unconnected ? {} : { connectionCount: result.quality.summary.edgeCount }),
			itemCount: result.quality.summary.nodeCount,
			score: result.quality.score,
		};
	}
	if (!spec) return {};
	if ("events" in spec) return { itemCount: spec.events.length };
	if ("categories" in spec) return { itemCount: spec.categories.length * spec.series.length };
	if ("states" in spec)
		return { connectionCount: spec.transitions.length, itemCount: spec.states.length };
	if ("tasks" in spec)
		return {
			connectionCount: spec.tasks.reduce((count, task) => count + (task.dependsOn?.length ?? 0), 0),
			itemCount: spec.tasks.length,
		};
	if ("entities" in spec)
		return { connectionCount: spec.relationships.length, itemCount: spec.entities.length };
	if ("classes" in spec)
		return { connectionCount: spec.relationships.length, itemCount: spec.classes.length };
	if ("regions" in spec)
		return {
			connectionCount: spec.regions.length,
			itemCount: spec.regions.reduce((sum, region) => sum + (region.items?.length ?? 0), 0),
		};
	if ("links" in spec) return { connectionCount: spec.links.length, itemCount: spec.nodes.length };
	if ("screens" in spec) {
		const count = (components: readonly { children?: readonly unknown[] }[]): number =>
			components.reduce(
				(sum, component) =>
					sum + 1 + count((component.children ?? []) as { children?: readonly unknown[] }[]),
				0,
			);
		return { itemCount: spec.screens.reduce((sum, screen) => sum + count(screen.children), 0) };
	}
	if ("people" in spec)
		return {
			connectionCount:
				spec.people.filter((person) => person.manager !== undefined).length +
				spec.dottedLines.length,
			itemCount: spec.people.length,
		};
	if ("stages" in spec)
		return {
			connectionCount: 0,
			itemCount: spec.stages.reduce((count, stage) => count + stage.steps.length, 0),
		};
	if ("quadrants" in spec) return { itemCount: spec.points.length };
	if ("root" in spec) return { itemCount: mindmapTopics(spec.root).length };
	return "participants" in spec
		? { connectionCount: spec.messages.length, itemCount: spec.participants.length }
		: {
				connectionCount: spec.edges.length,
				itemCount: Array.isArray(spec.nodes) ? spec.nodes.length : Object.keys(spec.nodes).length,
			};
}

export function BuildResultDetails({ pass, result }: { pass: number; result: StudioBuildResult }) {
	const summary = resultSummary(result);
	const guidance = result.ok ? null : failureCopy(result.status);

	return (
		<div className="studio__build-result">
			{guidance ? (
				<ul className="studio__build-issues">
					<li>
						<p>{guidance.message}</p>
						<small>{guidance.hint}</small>
					</li>
				</ul>
			) : null}

			<details className="studio__build-disclosure">
				<summary>Drawing details</summary>
				<dl>
					{summary.score === undefined ? null : (
						<div>
							<dt>Diagram score</dt>
							<dd>{summary.score.toFixed(1)}</dd>
						</div>
					)}
					{summary.itemCount === undefined ? null : (
						<div>
							<dt>Diagram items</dt>
							<dd>{summary.itemCount}</dd>
						</div>
					)}
					{summary.connectionCount === undefined ? null : (
						<div>
							<dt>Connections</dt>
							<dd>{summary.connectionCount}</dd>
						</div>
					)}
					<div>
						<dt>Drawing pass</dt>
						<dd>{pass}</dd>
					</div>
				</dl>
			</details>
		</div>
	);
}

function failureCopy(status: Exclude<StudioBuildResult, { ok: true }>["status"]): {
	hint: string;
	message: string;
} {
	switch (status) {
		case "invalid_input":
			return {
				message: "I couldn’t understand part of that diagram request.",
				hint: "Describe the main steps and how they connect, then try again.",
			};
		case "invalid_flowchart":
		case "invalid_mindmap":
		case "invalid_sequence":
		case "invalid_timeline":
		case "invalid_chart":
		case "invalid_state_machine":
		case "invalid_gantt":
		case "invalid_er_diagram":
		case "invalid_class_diagram":
		case "invalid_org_chart":
		case "invalid_venn_diagram":
		case "invalid_journey":
		case "invalid_sankey":
		case "invalid_wireframe":
		case "invalid_quadrant_chart":
			return {
				message: "This draft needs a clearer structure before it can be drawn.",
				hint: "Clarify the steps or simplify the connections, then try again.",
			};
		case "quality_failed":
			return {
				message: "This draft needs another pass before it is ready.",
				hint: "Ask Sketchi to simplify the flow or try a shorter description.",
			};
		case "limit_exceeded":
			return {
				message: "This diagram is too large to draw on one canvas.",
				hint: "Split it into smaller diagrams.",
			};
		case "render_failed":
			return {
				message: "The diagram could not be drawn this time.",
				hint: "Try again, or ask for a simpler version.",
			};
		case "export_failed":
			return {
				message: "The diagram was drawn, but its downloads are not ready.",
				hint: "Try generating the diagram again.",
			};
		case "storage_failed":
			return {
				message: "The diagram could not be saved this time.",
				hint: "Try again in a moment.",
			};
	}
}

export function assistantAsksQuestion(message: ChatMessage): boolean {
	if (message.role !== "assistant") {
		return false;
	}

	const lastText = [...message.parts]
		.reverse()
		.find((part) => part.type === "text" && part.text.trim().length > 0);

	return lastText?.type === "text" && lastText.text.trimEnd().endsWith("?");
}

export function AssistantFollowUp({ onCompose }: { onCompose: () => void }) {
	return (
		<div aria-label="Answer this question" className="studio__follow-ups">
			<Suggestion onClick={onCompose} suggestion="Write another answer" />
		</div>
	);
}

/** The first-visit heading. */
export function StudioIntro() {
	return <h1 className="studio__intro">What should we draw?</h1>;
}

/** A sample and starter prompts above the empty composer. */
export function StudioStarters({ onSelect }: { onSelect: (prompt: string) => void }) {
	return (
		<div className="studio__starters-wrap">
			<figure className="studio__sample">
				<figcaption className="studio__sample-caption">Example: deploy pipeline</figcaption>
				<div className="studio__sample-canvas">
					<DrawingEditor
						title={DEPLOY_PIPELINE_SCENE.title}
						revision="deploy-pipeline-sample"
						scene={DEPLOY_PIPELINE_DRAWING}
						viewModeEnabled={true}
						zenModeEnabled={true}
					/>
				</div>
			</figure>
			<div aria-label="Starter prompts" className="studio__starters">
				{STARTERS.map(({ label, prompt }) => (
					<Suggestion
						className="studio__starter"
						key={label}
						onClick={onSelect}
						suggestion={prompt}
						title={prompt}
					>
						{label}
					</Suggestion>
				))}
			</div>
		</div>
	);
}

export function StudioComposer({
	buildMode,
	composerRef,
	onSubmit,
	status,
}: {
	buildMode: boolean;
	composerRef: RefObject<HTMLTextAreaElement | null>;
	onSubmit: PromptInputProps["onSubmit"];
	status: ChatStatus;
}) {
	// Keep the draft editable, but block native submission until React can handle it.
	const hydrated = useHydrated();
	return (
		<div className="studio__composer">
			<PromptInput onSubmit={onSubmit}>
				<PromptInputBody>
					<label className="sr-only" htmlFor="playground-composer">
						Describe your diagram
					</label>
					<PromptInputTextarea
						id="playground-composer"
						ref={composerRef}
						placeholder={
							buildMode ? "Ask for changes to the sketch…" : "Describe a system or flow…"
						}
					/>
				</PromptInputBody>
				<PromptInputFooter className="justify-end">
					{/* After a failed request the button still sends (a retry), so it keeps
					    the send glyph; the error message above says what went wrong. */}
					<PromptInputSubmit
						aria-label={status === "submitted" || status === "streaming" ? "Stop" : "Send"}
						disabled={!hydrated}
						status={status === "error" ? "ready" : status}
					/>
				</PromptInputFooter>
			</PromptInput>
		</div>
	);
}
