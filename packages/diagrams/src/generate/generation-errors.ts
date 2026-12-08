import { Schema } from "effect";
import { stripGoogleModelPrefix } from "@sketchi/cloudflare/ai-gateway";

import type {
	DiagramGenerationCandidate,
	DiagramGenerationProviderId,
	DiagramGenerationRequest,
} from "./generation-request";
import { DiagramGenerationProviderIdSchema } from "./generation-request";

export class DiagramGenerationConfigurationError extends Schema.TaggedError<
	DiagramGenerationConfigurationError,
	{ readonly brand: unique symbol }
>()("DiagramGenerationConfigurationError", {
	message: Schema.String,
	provider: DiagramGenerationProviderIdSchema,
}) {}

class DiagramGenerationInputError extends Schema.TaggedError<
	DiagramGenerationInputError,
	{ readonly brand: unique symbol }
>()("DiagramGenerationInputError", {
	cause: Schema.Defect(),
	message: Schema.String,
	provider: DiagramGenerationProviderIdSchema,
	scenarioId: Schema.String,
}) {}

export class DiagramGenerationTransportError extends Schema.TaggedError<
	DiagramGenerationTransportError,
	{ readonly brand: unique symbol }
>()("DiagramGenerationTransportError", {
	cause: Schema.Defect(),
	message: Schema.String,
	operation: Schema.String,
	provider: DiagramGenerationProviderIdSchema,
	retryable: Schema.Boolean,
}) {}

export class DiagramGenerationHttpError extends Schema.TaggedError<
	DiagramGenerationHttpError,
	{ readonly brand: unique symbol }
>()("DiagramGenerationHttpError", {
	diagnostics: Schema.Array(Schema.String),
	durationMs: Schema.Number,
	provider: DiagramGenerationProviderIdSchema,
	raw: Schema.Unknown,
	retryable: Schema.Boolean,
	status: Schema.Number,
}) {}

export class DiagramGenerationResponseError extends Schema.TaggedError<
	DiagramGenerationResponseError,
	{ readonly brand: unique symbol }
>()("DiagramGenerationResponseError", {
	cause: Schema.Defect(),
	message: Schema.String,
	provider: DiagramGenerationProviderIdSchema,
}) {}

export class DiagramGenerationTimeoutError extends Schema.TaggedError<
	DiagramGenerationTimeoutError,
	{ readonly brand: unique symbol }
>()("DiagramGenerationTimeoutError", {
	message: Schema.String,
	provider: DiagramGenerationProviderIdSchema,
	/** One model call, retried while time remains, or the whole request, which ends it. */
	scope: Schema.Literals(["attempt", "request"]),
	timeoutMs: Schema.Number,
}) {}

/** The request needs more than Sketchi draws or than one answer may hold. */
export class DiagramGenerationLimitError extends Schema.TaggedError<
	DiagramGenerationLimitError,
	{ readonly brand: unique symbol }
>()("DiagramGenerationLimitError", {
	diagnostics: Schema.Array(Schema.String),
	/** `output_tokens`: the answer reached the output budget. `diagram_size`: a family limit. */
	limit: Schema.Literals(["output_tokens", "diagram_size"]),
	message: Schema.String,
	provider: DiagramGenerationProviderIdSchema,
}) {}

export type DiagramGenerationError =
	| DiagramGenerationConfigurationError
	| DiagramGenerationHttpError
	| DiagramGenerationInputError
	| DiagramGenerationLimitError
	| DiagramGenerationResponseError
	| DiagramGenerationTimeoutError
	| DiagramGenerationTransportError;

export function isRetryableGenerationError(error: DiagramGenerationError): boolean {
	switch (error._tag) {
		case "DiagramGenerationHttpError":
		case "DiagramGenerationTransportError":
			return error.retryable;
		case "DiagramGenerationTimeoutError":
			return error.scope === "attempt";
		case "DiagramGenerationConfigurationError":
		case "DiagramGenerationInputError":
		case "DiagramGenerationLimitError":
		case "DiagramGenerationResponseError":
			return false;
	}
}

export function errorMessage(cause: unknown, fallback: string): string {
	return cause instanceof Error ? cause.message : fallback;
}

function baseErrorCandidate(
	provider: DiagramGenerationProviderId,
	model: string,
	message: string,
): DiagramGenerationCandidate {
	return {
		diagnostics: [message],
		error: message,
		model,
		provider,
		text: "",
	};
}

export function generationErrorToCandidate(
	error: DiagramGenerationError,
	request: Pick<DiagramGenerationRequest, "model">,
): DiagramGenerationCandidate {
	if (error._tag === "DiagramGenerationHttpError") {
		return {
			diagnostics: [...error.diagnostics],
			durationMs: error.durationMs,
			error: `HTTP ${error.status}`,
			model: stripGoogleModelPrefix(request.model),
			provider: error.provider,
			raw: error.raw,
			text: "",
		};
	}

	if (error._tag === "DiagramGenerationLimitError") {
		return {
			...baseErrorCandidate(error.provider, stripGoogleModelPrefix(request.model), error.message),
			diagnostics: [error.message, ...error.diagnostics],
		};
	}

	return baseErrorCandidate(error.provider, stripGoogleModelPrefix(request.model), error.message);
}
