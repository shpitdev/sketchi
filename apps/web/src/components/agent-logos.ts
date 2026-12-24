import type { Html } from "effect/ui/html";

import { getAgentSetupEntry } from "./agent-setup-data";

export const featuredAgents = (["codex", "claude-code", "opencode"] as const).map(
	getAgentSetupEntry,
);

export const AgentLogos = (h: Html.H<never>) =>
	h.span.class("agent-logos").children(
		featuredAgents.map(({ icon }, index) =>
			h.span
				.class("agent-logos__logo")
				.style({ "--n": `${index}` })
				.children(h.img.attrs({ alt: "", src: icon })),
		),
	);
