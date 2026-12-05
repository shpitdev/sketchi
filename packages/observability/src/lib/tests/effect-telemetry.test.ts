import { readFileSync } from "node:fs";

import { assert, describe, it } from "@effect/vitest";
import { Effect, Exit, Schema, Scope } from "effect";

import {
	makeWorkersTelemetryLayer,
	type TelemetryExportTarget,
	withTelemetryCorrelation,
	withTelemetryExport,
} from "../effect-telemetry";
import { SPAN_ROW_SCHEMA, type TelemetrySpanRow } from "../rows";

class TestFailure extends Schema.TaggedError<TestFailure, { readonly brand: unique symbol }>()(
	"TestFailure",
	{
		detail: Schema.String,
		message: Schema.String,
	},
) {}

interface StreamField {
	readonly name: string;
	readonly required: boolean;
	readonly type: string;
}

const streamSchema = JSON.parse(
	readFileSync(new URL("../../../spans.schema.json", import.meta.url), "utf8"),
) as { readonly fields: readonly StreamField[] };

function fakeExport() {
	const sends: TelemetrySpanRow[][] = [];
	const scope = Scope.makeUnsafe();
	const target: TelemetryExportTarget = {
		pipeline: {
			send: (records) => {
				sends.push(records as TelemetrySpanRow[]);
				return Promise.resolve();
			},
		},
		scope,
	};
	return { close: Scope.close(scope, Exit.void), sends, target };
}

describe("request span export", () => {
	it.effect("writes rows the spans stream schema accepts", () => {
		const { close, sends, target } = fakeExport();
		return withTelemetryCorrelation(
			Effect.fail(new TestFailure({ detail: "d", message: "m" })).pipe(
				Effect.withSpan("schema.child"),
				Effect.exit,
			),
			{ attemptId: "attempt_schema", runId: "run_schema" },
		).pipe(
			withTelemetryExport(target),
			Effect.withSpan("schema.root"),
			Effect.provide(
				makeWorkersTelemetryLayer({
					resource: { environment: "test", serviceName: "test", serviceVersion: "1" },
				}),
			),
			Effect.tap(() => close),
			Effect.tap(() =>
				Effect.sync(() => {
					const fields = new Map(streamSchema.fields.map((field) => [field.name, field]));
					const rows = sends.flat();
					assert.isAbove(rows.length, 0);
					for (const row of rows) {
						for (const [key, value] of Object.entries(row)) {
							const field = fields.get(key);
							assert.isDefined(field, `${key} is not a stream field`);
							const expected =
								field?.type === "string" || field?.type === "timestamp" ? "string" : "number";
							assert.strictEqual(typeof value, expected, key);
						}
						for (const field of streamSchema.fields) {
							if (field.required) assert.property(row, field.name);
						}
						assert.strictEqual(row.schema, SPAN_ROW_SCHEMA);
					}
					const child = rows.find((row) => row.name === "schema.child");
					assert.strictEqual(child?.run_id, "run_schema");
					assert.strictEqual(child?.attempt_id, "attempt_schema");
					assert.strictEqual(child?.error_tag, "TestFailure");
				}),
			),
		);
	});
});
