import { assert, describe, it } from "@effect/vitest";

import { spanRows } from "../rows";

const half = "🎉".slice(0, 1);
const otherHalf = "😀".slice(0, 1);

describe("span rows", () => {
	it("holds no half emoji, which would make DuckDB refuse every query that reads the row", () => {
		const whole = { label: "Ship 🎉", path: "C:\\ud83c", quote: '"\\"' };
		const [row] = spanRows({
			attributes: {
				"sketchi.input": { code: `"${half}"`, nodes: { [half]: "A", [otherHalf]: "B" } },
			},
			cause: `Error: ${half}`,
			duration_ms: 1,
			end_time: "2026-01-01T00:00:00.001Z",
			error: { issues: [{ message: `Step "aaa${half}…" is too long.`, ...whole }] },
			error_message: `aaa${half}`,
			events: [{ attributes: whole, name: "whole", seq: 1, time: "", type: "event" }],
			kind: "internal",
			name: "journey.build",
			outcome: "failure",
			service: "test",
			span_id: "1",
			start_time: "2026-01-01T00:00:00.000Z",
			trace_id: "1",
		});
		assert.deepStrictEqual(JSON.parse(row!.attributes), {
			"sketchi.input": { code: '"\ufffd"', nodes: { "\\ud83c": "A", "\\ud83d": "B" } },
		});
		assert.deepStrictEqual(JSON.parse(row!.error!), {
			issues: [{ message: 'Step "aaa\ufffd…" is too long.', ...whole }],
		});
		assert.strictEqual(row!.cause, "Error: \ufffd");
		assert.strictEqual(row!.error_message, "aaa\ufffd");
		assert.strictEqual(
			row!.events,
			JSON.stringify([{ attributes: whole, name: "whole", seq: 1, time: "", type: "event" }]),
		);
	});
});
