import { DIAGRAM_AGENT_SYSTEM_PROMPT } from "@sketchi/diagrams/build/policy";
import { Prompt } from "effect/ai";
/**
 * Studio's system prompt, plus the logos the user named. The model may only use
 * those slugs; anything else is dropped before the build. The shared prompt ends
 * in a cache breakpoint, so every chat reads the tools and rules from Anthropic's
 * prompt cache; the per-request logo list follows it. The breakpoint keeps the
 * prefix for an hour rather than five minutes: chats often resume after a pause
 * longer than five minutes, and rewriting the whole prefix then costs more than the
 * dearer 1-hour write.
 */
export function studioSystemPrompt(
	logos: readonly { readonly name: string; readonly slug: string }[],
): Prompt.Prompt {
	return Prompt.make([
		{
			role: "system",
			content: DIAGRAM_AGENT_SYSTEM_PROMPT,
			options: { anthropic: { cacheControl: { type: "ephemeral", ttl: "1h" } } },
		},
		...(logos.length === 0
			? []
			: [
					{
						role: "system" as const,
						content: [
							"NODE LOGOS",
							`- Logos for technologies the user named: ${logos
								.map((logo) => `${logo.slug} (${logo.name})`)
								.join(", ")}.`,
							"- In a flowchart, set logos: true and keep each technology's name in its node label; the logo follows the label.",
							`- When a sequence participant is about one of these technologies, set its icon to { "slug": "<slug>" } with a slug from this list exactly, and keep the technology's name in its label. Leave icon off every other participant. Never invent a slug.`,
						].join("\n"),
					},
				]),
	]);
}
