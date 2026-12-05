// @vitest-environment node
import { existsSync } from "node:fs";
import { resolve } from "node:path";

import { afterEach, expect, it } from "vitest";

import { makeIconsHttpHandler } from "../src/http.server";

const cleanups: (() => void | Promise<void>)[] = [];
afterEach(async () => {
	for (const cleanup of cleanups.splice(0)) await cleanup();
});

it("exports only safe request headers, even in a failed response's error, while retaining request correlation", async () => {
	const runtime = makeIconsHttpHandler();
	const rows: unknown[] = [];
	const pending: Promise<unknown>[] = [];
	try {
		const response = await runtime.fetch(
			new Request("https://headers.example/api/icons/kubernetes", {
				headers: {
					"cf-connecting-ip": "192.0.2.41",
					"cf-connecting-ipv6": "2001:db8::41",
					"true-client-ip": "192.0.2.42",
					"x-real-ip": "192.0.2.43",
					"x-forwarded-for": "192.0.2.44, 192.0.2.45",
					forwarded: 'for="[2001:db8::46]";by=192.0.2.47',
					"x-original-forwarded-for": "192.0.2.48",
					"x-client-ip": "192.0.2.49",
					"x-envoy-external-address": "192.0.2.50",
					"x-forwarded-host": "192.0.2.51",
					authorization: "Bearer private-value",
					cookie: "session=private-value",
					"cf-ray": "safe-ray",
					traceparent: "00-0123456789abcdef0123456789abcdef-0123456789abcdef-01",
					"x-sketchi-client": "sketchi-cli",
					accept: "application/json",
				},
			}),
			{
				ASSETS: { fetch: async () => new Response("", { status: 503 }) },
				TELEMETRY_SPANS: {
					send: async (batch) => {
						rows.push(...batch);
					},
				},
			},
			{
				waitUntil: (promise) => {
					pending.push(promise);
				},
			},
		);
		await Promise.all(pending);
		expect(response.status).toBe(500);
		expect(rows).toEqual(
			expect.arrayContaining([
				expect.objectContaining({
					name: "icons.http",
					kind: "server",
					trace_id: "0123456789abcdef0123456789abcdef",
					parent_span_id: "0123456789abcdef",
					outcome: "failure",
				}),
			]),
		);
		const serialized = JSON.stringify(rows);
		expect(serialized).not.toMatch(/192\.0\.2\.|2001:db8|private-value/);
		expect(serialized).toContain("safe-ray");
		expect(serialized).toContain("sketchi-cli");
		expect(serialized).toContain("application/json");
		expect(serialized).toContain(response.headers.get("x-sketchi-run-id"));
	} finally {
		await runtime.dispose();
		await Promise.all(pending);
	}
});

it("serves no pipeline reports or source review data", () => {
	const publicRoot = resolve(process.cwd(), "apps/icons/public");
	expect(existsSync(resolve(publicRoot, "output/reports"))).toBe(false);
	expect(existsSync(resolve(publicRoot, "output/review"))).toBe(false);
	expect(existsSync(resolve(publicRoot, "icons-manifest.json"))).toBe(true);
});
