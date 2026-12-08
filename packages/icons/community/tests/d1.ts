import type { D1Client } from "@effect/sql-d1";
import { convertV4MiniflareOptions, Miniflare } from "miniflare";
import { readFile } from "node:fs/promises";

const MIGRATION = new URL(
	"../../../../infra/migrations/community-icons/0001_community_icons.sql",
	import.meta.url,
);

export async function openD1(): Promise<{
	database: D1Client.D1ClientConfig["db"];
	dispose: () => Promise<void>;
}> {
	const runtime = new Miniflare(
		convertV4MiniflareOptions({ modules: true, script: "export default {}", d1Databases: ["DB"] }),
	);
	const database = await runtime.getD1Database("DB");
	const statements = (await readFile(MIGRATION, "utf8")).split(";").filter((sql) => sql.trim());
	await database.batch(statements.map((sql) => database.prepare(sql)));
	return { database, dispose: () => runtime.dispose() };
}
