import type { D1Client } from "@effect/sql-d1";
import { convertV4MiniflareOptions, Miniflare } from "miniflare";
export async function openD1(): Promise<{
	database: D1Client.D1ClientConfig["db"];
	dispose: () => Promise<void>;
}> {
	const runtime = new Miniflare(
		convertV4MiniflareOptions({ modules: true, script: "export default {}", d1Databases: ["DB"] }),
	);
	return {
		database: await runtime.getD1Database("DB"),
		dispose: () => runtime.dispose(),
	};
}
