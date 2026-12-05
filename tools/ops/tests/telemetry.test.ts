// Telemetry commands through the real entrypoint, with `duckdb` and `infisical` as recording
// stubs on PATH.
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, test } from "vitest";

import { INIT_SQL, VIEWS_SQL } from "../src/telemetry/db";
import { executable, runOps, scratch } from "./harness";

function stubs() {
	const dir = scratch("ops-telemetry-");
	const bin = join(dir, "bin");
	mkdirSync(bin);
	const calls = join(dir, "calls.jsonl");
	for (const name of ["duckdb", "infisical"]) {
		executable(
			join(bin, name),
			`import { appendFileSync } from "node:fs";
const args = process.argv.slice(2);
appendFileSync(${JSON.stringify(calls)}, JSON.stringify({ name: ${JSON.stringify(name)}, args, env: process.env.TELEMETRY_ENV ?? null }) + "\\n");
`,
		);
	}
	return {
		env: {
			CLOUDFLARE_ACCOUNT_ID: "test-account",
			INFISICAL_PROJECT_ID: "test-project",
			PATH: `${bin}:${process.env["PATH"]}`,
		},
		calls: () =>
			readFileSync(calls, "utf8")
				.trim()
				.split("\n")
				.map((line) => JSON.parse(line) as { name: string; args: string[]; env: string | null }),
	};
}

describe("telemetry", () => {
	test("pnpm db runs DuckDB on the init file directly with a token, and through Infisical without", () => {
		const stub = stubs();
		const direct = runOps(["db", "--", "--preview", "-c", "SELECT 1"], {
			env: { ...stub.env, R2_DATA_READ_TOKEN: "read-token" },
		});
		expect(direct.status, direct.stderr).toBe(0);
		const viaInfisical = runOps(["db", "--", "-c", "SELECT 1"], {
			env: { ...stub.env, R2_DATA_READ_TOKEN: "" },
		});
		expect(viaInfisical.status, viaInfisical.stderr).toBe(0);
		const opening = (environment: string) => [
			"-init",
			INIT_SQL,
			"-cmd",
			expect.stringContaining(`test-account_sketchi-telemetry-${environment}' AS telemetry`),
			"-cmd",
			expect.stringContaining("' AS codemode_history"),
			"-cmd",
			`.read "${VIEWS_SQL}"`,
		];
		expect(stub.calls()).toEqual([
			{ name: "duckdb", args: [...opening("preview"), "-c", "SELECT 1"], env: "preview" },
			{
				name: "infisical",
				args: [
					"run",
					"--projectId",
					"test-project",
					"--env",
					"prod",
					"--silent",
					"--",
					"pnpm",
					"db",
					"-c",
					"SELECT 1",
				],
				env: null,
			},
		]);
	});
});
