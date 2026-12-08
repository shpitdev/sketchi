import { Schema } from "effect";
import { FlowchartDocumentSchema } from "../families/flowchart/document";
import { FlowchartEditsSchema } from "../families/flowchart/edits";
import { StateMachineDefaultWarningSchema } from "../families/state-machine/document";
import { CanonicalDiagramSchema } from "../family-registry";
import { DiagramGenerationPrompt } from "./generation-prompt";
import { DiagramStyle } from "./requested-styles";

const diagramGenerationProviderIds: readonly [
	"fixture",
	"cloudflare-anthropic",
	"cloudflare-google-ai-studio",
	"google-ai-studio",
] = ["fixture", "cloudflare-anthropic", "cloudflare-google-ai-studio", "google-ai-studio"];

export const DiagramGenerationProviderIdSchema = Schema.Literals(diagramGenerationProviderIds);
export type DiagramGenerationProviderId = typeof DiagramGenerationProviderIdSchema.Type;

export const DiagramGenerationUsage = Schema.Struct({
	inputTokens: Schema.optional(Schema.Number).pipe(Schema.mutableKey),
	outputTokens: Schema.optional(Schema.Number).pipe(Schema.mutableKey),
	totalTokens: Schema.optional(Schema.Number).pipe(Schema.mutableKey),
}).annotate({ identifier: "DiagramGenerationUsage" });

export interface DiagramGenerationUsage extends Schema.Schema.Type<typeof DiagramGenerationUsage> {}

export const DiagramGenerationCandidate = Schema.Struct({
	/** Model calls the request made, counting retries and repairs. */
	attempts: Schema.optional(Schema.Number),
	diagnostics: Schema.Array(Schema.String).pipe(Schema.mutable),
	warnings: Schema.optionalKey(Schema.Array(StateMachineDefaultWarningSchema).pipe(Schema.mutable)),
	diagram: Schema.optional(CanonicalDiagramSchema),
	/** A flowchart's document as the model wrote it, checked; `diagram` is what it draws. */
	flowchart: Schema.optional(FlowchartDocumentSchema),
	/** The edits a flowchart revision wrote, which made `flowchart` from the base document. */
	edits: Schema.optional(FlowchartEditsSchema),
	durationMs: Schema.optional(Schema.Number),
	error: Schema.optional(Schema.String),
	model: Schema.String,
	provider: DiagramGenerationProviderIdSchema,
	raw: Schema.optional(Schema.Unknown),
	/** Colors and shapes the request asked for, for the host to apply after the build. */
	styles: Schema.optional(Schema.Array(DiagramStyle).pipe(Schema.mutable)),
	text: Schema.String,
	usage: Schema.optional(DiagramGenerationUsage),
}).annotate({ identifier: "DiagramGenerationCandidate" });

export interface DiagramGenerationCandidate extends Schema.Schema.Type<
	typeof DiagramGenerationCandidate
> {}

export const DiagramGenerationRequest = Schema.Struct({
	maxOutputTokens: Schema.optional(Schema.Number),
	model: Schema.String.check(
		Schema.isPattern(/^(?:(?:anthropic|google|google-ai-studio)\/)?[A-Za-z0-9._-]{1,128}$/),
	),
	prompt: DiagramGenerationPrompt,
	temperature: Schema.optional(Schema.Number),
}).annotate({ identifier: "DiagramGenerationRequest" });

export interface DiagramGenerationRequest extends Schema.Schema.Type<
	typeof DiagramGenerationRequest
> {}
