import "@tanstack/react-start/server-only";

import type { ClientLimitNamespace, CommunityEnv } from "@sketchi/community-icons";
import type { CloudflareAiGatewayProvider } from "@sketchi/cloudflare/ai-gateway";
import type { WorkersAiRunner } from "@sketchi/diagrams/generate/jev-workers-ai";
import type { TelemetryPipeline } from "@sketchi/observability";

import type { CodeModePngRendererNamespace } from "../features/render/browser-renderer.server";
import type { IconDrawBudgetNamespace } from "../features/icons/budget-object.server";
import type { StudioAssetsBinding } from "../features/build/icon-catalog.server";
import type { StudioObjectBucket } from "../features/projects/bucket.server";

export interface StudioEnv {
	/** Workers AI: the AI Gateway for generation, and `run` for Jev's family narrowing. */
	AI?: CloudflareAiGatewayProvider & Partial<WorkersAiRunner>;
	ASSETS?: StudioAssetsBinding;
	CODEMODE_PNG_RENDERER?: CodeModePngRendererNamespace;
	/** D1: the community icons the icons app publishes, which diagrams draw by slug. */
	COMMUNITY_ICONS?: CommunityEnv["COMMUNITY_ICONS"];
	LOADER?: import("../features/mcp/sandbox.server").SketchiWorkerLoader;
	/** R2: build artifacts and Studio projects. */
	SKETCHI_ARTIFACTS: StudioObjectBucket;
	/** Icon draws a day across every client; the bound on drawing spend. Unset allows none. */
	SKETCHI_ICON_DAILY_DRAWS?: string;
	/** One limit object per client address, counting its icon draw requests. */
	ICON_DRAW_CLIENT_LIMIT?: ClientLimitNamespace;
	/** The daily icon-draw count. */
	ICON_DRAW_BUDGET?: IconDrawBudgetNamespace;
	TELEMETRY_SPANS?: TelemetryPipeline;
}
