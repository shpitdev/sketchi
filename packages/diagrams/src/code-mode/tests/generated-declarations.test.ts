import { expect, it } from "vitest";
import { generatedDeclarationModules } from "../declarations/generate-declarations";

// Regenerate with `vitest run -u` on this file after a request or result schema changes.
it("keeps the generated Code Mode declarations in step with the schemas", async () => {
	for (const [file, source] of generatedDeclarationModules()) {
		await expect(source).toMatchFileSnapshot(`../declarations/${file}`);
	}
});
