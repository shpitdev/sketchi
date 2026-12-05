// @vitest-environment node
import { describe, expect, it } from "@effect/vitest";
import { Context, Effect, Layer } from "effect";
import { McpClient, McpProtocol } from "effect/ai";
import { FetchHttpClient } from "effect/http";
import { handleIconMcpRequest } from "../src/features/mcp/mcp.server";

type Assets = (url: URL) => Promise<Response>;

/** An unchanged 2025-11-25 client of the Worker's /mcp boundary at `origin`. */
const clientFor = (origin: string, assets: Assets) =>
	Layer.build(
		McpClient.layerHttp({
			name: "icons-policy",
			version: "1",
			protocol: McpProtocol.v2025_11_25,
			url: `${origin}/mcp`,
		}).pipe(
			Layer.provide(FetchHttpClient.layer),
			Layer.provide(
				Layer.succeed(FetchHttpClient.Fetch, ((input, init) =>
					handleIconMcpRequest(
						new Request(input, init),
						{ ASSETS: { fetch: (url) => assets(new URL(url instanceof Request ? url.url : url)) } },
						() => {},
					)) as typeof fetch),
			),
		),
	).pipe(Effect.map(Context.get(McpClient.McpClient)));
const svg: Assets = async (url) => new Response(`<svg data-origin="${url.origin}" />`);

describe("icons MCP tools", () => {
	it.effect("lists exactly get_icon and search_icons", () =>
		Effect.gen(function* () {
			const client = yield* clientFor("https://one.test", svg);
			expect((yield* client.listTools()).map((tool) => tool.name).sort()).toEqual([
				"get_icon",
				"search_icons",
			]);
		}).pipe(Effect.scoped),
	);
});
