import "@tanstack/react-start/server-only";

import type { ClientLimitNamespace, CommunityEnv } from "@sketchi/community-icons";
import type { CloudflareAiGatewayProvider } from "@sketchi/cloudflare/ai-gateway";
import type { WorkersAiRunner } from "@sketchi/cloudflare/jev-workers-ai";
import type { TelemetryPipeline } from "@sketchi/observability";

import type { CodeModePngRendererNamespace } from "../features/render/browser-renderer.server";
import type { IconDrawBudgetNamespace } from "../features/icons/budget-object.server";
import type { StudioAssetsBinding } from "../features/build/icon-catalog.server";
import type { StudioObjectBucket } from "../features/projects/bucket.server";

export interface StudioEnv {
	AI?: CloudflareAiGatewayProvider & Partial<WorkersAiRunner>;
	ASSETS?: StudioAssetsBinding;
	CODEMODE_PNG_RENDERER?: CodeModePngRendererNamespace;
	COMMUNITY_ICONS?: CommunityEnv["COMMUNITY_ICONS"];
	LOADER?: import("../features/mcp/sandbox.server").SketchiWorkerLoader;
	SKETCHI_ARTIFACTS: StudioObjectBucket;
	/** Unset allows none. */
	SKETCHI_ICON_DAILY_DRAWS?: string;
	ICON_DRAW_CLIENT_LIMIT?: ClientLimitNamespace;
	ICON_DRAW_BUDGET?: IconDrawBudgetNamespace;
	TELEMETRY_SPANS?: TelemetryPipeline;
}
