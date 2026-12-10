import { Schema } from "effect";
import { FlowchartDocumentSchema } from "@sketchi/diagrams/families/flowchart/document/document-schemas";
import { FlowchartEditsSchema } from "@sketchi/diagrams/families/flowchart/edits";
import { StateMachineDefaultWarningSchema } from "@sketchi/diagrams/families/state-machine/document";
import { CanonicalDiagramSchema } from "@sketchi/diagrams/family-registry";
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
	attempts: Schema.optional(Schema.Number),
	diagnostics: Schema.Array(Schema.String).pipe(Schema.mutable),
	warnings: Schema.optionalKey(Schema.Array(StateMachineDefaultWarningSchema).pipe(Schema.mutable)),
	diagram: Schema.optional(CanonicalDiagramSchema),
	flowchart: Schema.optional(FlowchartDocumentSchema),
	edits: Schema.optional(FlowchartEditsSchema),
	durationMs: Schema.optional(Schema.Number),
	error: Schema.optional(Schema.String),
	model: Schema.String,
	provider: DiagramGenerationProviderIdSchema,
	raw: Schema.optional(Schema.Unknown),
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
