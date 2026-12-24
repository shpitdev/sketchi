import type { View } from "effect/ui";
import type { Html } from "effect/ui/html";

import { type AgentSetupEntry, agentSetupEntries } from "./components/agent-setup-data";
import { AgentSetupDetail, AgentSetupHub } from "./components/agent-setup-view";
import { BenefitStrip } from "./components/benefit-strip";
import { CliBand } from "./components/cli-band";
import { DocsView } from "./components/docs-view";
import { HomeHero } from "./components/home-hero";
import { IconWall } from "./components/icon-wall";
import { SITE_DESCRIPTION } from "./lib/site-meta";
import type { WebSurfaceUrls } from "./lib/surface-urls";

interface SitePage {
	readonly title: string;
	readonly description: string;
	readonly View: (h: Html.H<never>, surfaceUrls: WebSurfaceUrls) => View.Children<never, never>;
}

const agentPage = (entry: AgentSetupEntry): SitePage => ({
	title: `${entry.name} setup – Sketchi`,
	description: `${
		entry.badge === "Plugin"
			? `Install the Sketchi plugin in ${entry.name}`
			: `Connect ${entry.name} to the Sketchi MCP server`
	} so it can draw Excalidraw diagrams when you ask for one.`,
	View: (h) => [AgentSetupDetail(h, entry)],
});

export const sitePages: Readonly<Record<string, SitePage>> = {
	"/": {
		title: "Sketchi: Excalidraw diagrams from a description",
		description: SITE_DESCRIPTION,
		View: (h, { icons, playground }) => [
			HomeHero(h, playground),
			BenefitStrip(h),
			CliBand(h),
			IconWall(h, icons),
		],
	},
	"/docs": {
		title: "Docs – Sketchi",
		description:
			"Make diagrams with Sketchi in the browser playground, from a coding agent, or with the sketchi command-line tool.",
		View: (h, { playground }) => [DocsView(h, playground)],
	},
	"/agents": {
		title: "Agent setup – Sketchi",
		description:
			"Add Sketchi to Codex, Claude Code, OpenCode or Antigravity, so your agent can draw and edit Excalidraw diagrams for you.",
		View: (h) => [AgentSetupHub(h)],
	},
	...Object.fromEntries(agentSetupEntries.map((entry) => [entry.href, agentPage(entry)])),
};
