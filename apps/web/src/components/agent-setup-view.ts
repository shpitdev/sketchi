import type { Html } from "effect/ui/html";

import { type AgentSetupEntry, agentSetupEntries, codeModeMcpEndpoint } from "./agent-setup-data";
import { BrandTile } from "./brand-tile";
import { CommandBlock } from "./command-block";

type H = Html.H<never>;

const NoAccountNeeded = (h: H) =>
	h.p.class("agent-page__fact").children("No account or API key needed.");

const AgentCard = (h: H, { accent, badge, href, icon, name }: AgentSetupEntry) =>
	h.a
		.class("agent-card")
		.attr("href", href)
		.style({ "--tile-accent": accent })
		.children(
			BrandTile(h, icon, 30),
			h.span
				.class("agent-card__label")
				.children(
					h.span.class("agent-card__name").children(name),
					h.span.class("badge").children(badge),
				),
			h.span.class("agent-card__cta").children("Set up →"),
		);

export const AgentSetupHub = (h: H) =>
	h.section
		.class("sk-section agent-page")
		.children(
			h.div
				.class("sk-shell")
				.children(
					h.h1.class("agent-page__title").children("Add Sketchi to your agent"),
					NoAccountNeeded(h),
					h.div.class("agent-grid").children(agentSetupEntries.map((entry) => AgentCard(h, entry))),
					h.div
						.class("agent-endpoint")
						.children(
							h.h2.class("agent-endpoint__title").children("Other MCP clients"),
							CommandBlock(h, "MCP server URL", codeModeMcpEndpoint),
						),
				),
		);

export const AgentSetupDetail = (h: H, { badge, icon, name, steps }: AgentSetupEntry) =>
	h.section
		.class("sk-section agent-page")
		.children(
			h.div
				.class("sk-shell agent-detail")
				.children(
					h.a.class("agent-backlink").attr("href", "/agents").children("← All agents"),
					h.div
						.class("agent-detail__title")
						.children(
							BrandTile(h, icon, 40),
							h.h1.class("agent-page__title").children(name),
							h.span.class("badge").children(badge),
						),
					NoAccountNeeded(h),
					h.ol
						.class("agent-steps")
						.children(
							steps.map(({ kind, label, value }) =>
								h.li
									.class("agent-step")
									.children(
										h.h2.children(label),
										CommandBlock(h, label, value, kind === "prompt" ? "prose" : "code"),
									),
							),
						),
				),
		);
