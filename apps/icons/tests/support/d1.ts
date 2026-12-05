import type { D1Client } from "@effect/sql-d1";
import { convertV4MiniflareOptions, Miniflare } from "miniflare";
/** Actual isolated workerd D1, in memory; no SQL matching or prepared-statement emulation. */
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
