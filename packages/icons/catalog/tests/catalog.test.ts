import { describe, expect, it } from "vitest";

import { iconManifest } from "../src/catalog";

describe("committed icon catalog", () => {
	it("fits the Worker bundle and carries no review fields", () => {
		const shipped = JSON.stringify(iconManifest);
		expect(shipped).not.toContain('"flags"');
		expect(shipped).not.toContain('"similarityGroupSize"');
		expect(Buffer.byteLength(shipped)).toBeLessThan(900_000);
	});
});
