// The client/server boundary plugin the Worker apps load from tools/build-config.
import { expect, test } from "vitest";

import { clientServerBoundary } from "../../build-config/client-server-boundary";

type Hook = (this: unknown, ...args: unknown[]) => unknown;
const hook = (value: unknown) => value as Hook;

/** Runs the boundary plugin over one client chunk holding these module ids; returns its error. */
function clientBuildError(moduleIds: string[]) {
	const plugin = clientServerBoundary("studio");
	const bundle = {
		"client.js": { type: "chunk", modules: Object.fromEntries(moduleIds.map((id) => [id, {}])) },
	};
	try {
		hook(plugin.generateBundle).call(
			{
				error: (message: string) => {
					throw new Error(message);
				},
			},
			{},
			bundle,
		);
		return undefined;
	} catch (error) {
		return (error as Error).message;
	}
}

// Regression: after apps/playground moved to apps/studio, a hard-coded feature-path pattern
// stopped matching and feature server modules could reach the client bundle unnoticed.
test("Studio client builds reject its server and feature server modules", () => {
	const root = "/repo/apps/studio/src";
	for (const leaked of [
		`${root}/server/runtime.server.ts`,
		`${root}/features/chat/model.server.ts`,
		`${root}/features/mcp/mcp-docs.server.ts?worker`,
		"C:\\repo\\apps\\studio\\src\\features\\build\\http.server.ts",
	]) {
		expect(clientBuildError([`${root}/routes/index.tsx`, leaked])).toMatch(/server modules/);
	}
	expect(
		clientBuildError([
			`${root}/routes/index.tsx`,
			`${root}/features/chat/chat-client.ts`,
			"/repo/packages/diagrams/src/build/index.ts",
		]),
	).toBeUndefined();
});
