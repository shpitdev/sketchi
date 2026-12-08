import "@tanstack/react-start/server-only";

/** Calls still go through the shared gateway until Sketchi's has keys. */
export const studioAi = {
	gatewayId: "google-ai-studio",
	generateModel: "anthropic/claude-haiku-5-5",
	studioModel: "anthropic/claude-haiku-5-5",
} as const;
