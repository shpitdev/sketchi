import { convertSceneToExcalidraw } from "@sketchi/drawing/excalidraw";
import { DrawingEditor } from "@sketchi/editor-surface";
import { useAtom } from "@effect/atom-react";
import { useHydrated } from "@tanstack/react-router";
import { AsyncResult } from "effect/reactivity";
import { type ChatStatus } from "@/features/chat/chat-message";
import { type RefObject } from "react";

import {
	PromptInput,
	PromptInputBody,
	PromptInputFooter,
	type PromptInputProps,
	PromptInputSubmit,
	PromptInputTextarea,
} from "@/components/ai-elements/prompt-input";
import { IconActionBar, IconButton, IconLink, IconRouteLink } from "@/components/icon-action";
import { Suggestion } from "@/components/ai-elements/suggestion";

import { type ArtifactFileUrls } from "@/features/artifacts/artifact-view-client";
import { svgDownload } from "@/features/artifacts/svg-download";
import { resourceError } from "@/features/projects/client";
import { DEPLOY_PIPELINE_SCENE } from "./deploy-pipeline-sample";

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
	const [svg, downloadSvg] = useAtom(svgDownload);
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
				<IconButton
					disabled={svg.waiting}
					icon="download"
					label="Download SVG"
					onClick={() => downloadSvg(artifact.artifactId)}
					showLabel
				/>
			</IconActionBar>
			{AsyncResult.isFailure(svg) ? (
				<p className="studio__note" role="alert">
					{resourceError(svg, "The SVG could not be made. Try again.")}
				</p>
			) : null}
			<p className="studio__note">Anyone with the link can view it · not tied to an account</p>
		</div>
	);
}

export function StudioIntro() {
	return <h1 className="studio__intro">What should we draw?</h1>;
}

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
