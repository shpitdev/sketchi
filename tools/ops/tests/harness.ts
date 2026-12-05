import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { onTestFinished } from "vitest";

export const repoRoot = fileURLToPath(new URL("../../../", import.meta.url));

export function scratch(prefix: string) {
	const dir = mkdtempSync(join(tmpdir(), prefix));
	onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
	return dir;
}

/** Writes an executable Node script. */
export function executable(path: string, source: string) {
	writeFileSync(path, `#!${process.execPath}\n${source}`, { mode: 0o755 });
}
