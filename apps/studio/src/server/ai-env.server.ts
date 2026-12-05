import "@tanstack/react-start/server-only";

/**
 * Studio's AI Gateway and models. Calls still go through the shared gateway until Sketchi's
 * has keys.
 */
export const studioAi = {
	gatewayId: "google-ai-studio",
	/** `generate` and the CLI, on Anthropic. */
	generateModel: "anthropic/claude-haiku-5-5",
	/** Studio chat, on Anthropic. */
	studioModel: "anthropic/claude-haiku-5-5",
} as const;
