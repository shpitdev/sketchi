// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

import { convertSvgToExcalidraw } from "../convert";
import * as flatten from "../flatten";
import { parseSvg } from "../parse";
import type { CanonicalSvgDocument } from "../types";

type ParseOptions = NonNullable<Parameters<typeof parseSvg>[1]>;

function mustParse(source: string, options: ParseOptions = {}) {
	const result = parseSvg(source, { sourceName: "inline.svg", ...options });
	if (!result.ok) throw new Error(JSON.stringify(result.diagnostics));
	return result.document;
}

const codes = (document: CanonicalSvgDocument) => document.diagnostics.map(({ code }) => code);

describe("SVG import spend bounds", () => {
	it.each([
		[
			"expansions",
			'<svg><defs><path id="leaf" d="M0 0h1v1H0z"/><g id="a"><use href="#leaf"/><use href="#leaf"/></g><g id="b"><use href="#a"/><use href="#a"/></g><g id="c"><use href="#b"/><use href="#b"/></g><g id="d"><use href="#c"/><use href="#c"/></g></defs><use href="#d"/></svg>',
			{ maxDepth: 16, maxExpansions: 10, maxShapes: 100 },
		],
		[
			"depth",
			'<svg><defs><path id="leaf" d="M0 0h1v1H0z"/><g id="a"><use href="#leaf"/></g><g id="b"><use href="#a"/></g><g id="c"><use href="#b"/></g></defs><use href="#c"/></svg>',
			{ maxDepth: 2, maxExpansions: 100, maxShapes: 100 },
		],
		[
			"shapes",
			'<svg><path d="M0 0h1v1H0z"/><path d="M2 0h1v1H2z"/><path d="M4 0h1v1H4z"/></svg>',
			{ maxDepth: 16, maxExpansions: 100, maxShapes: 2 },
		],
	])("stops use expansion at its %s budget", (_budget, svg, useExpansion) => {
		const document = mustParse(svg, { useExpansion });
		expect(document.metrics.usesResolved).toBeLessThanOrEqual(useExpansion.maxExpansions);
		expect(document.shapes.length).toBeLessThanOrEqual(useExpansion.maxShapes);
		expect(codes(document)[0]).toBe("use-expansion-limit-exceeded");
		expect(convertSvgToExcalidraw(document).ok).toBe(false);
	});

	it("rejects an over-budget pathological path before flattening it", () => {
		const flattened: string[] = [];
		const original = flatten.flattenPrimitive;
		const spy = vi.spyOn(flatten, "flattenPrimitive").mockImplementation((...args) => {
			flattened.push(args[1].id ?? args[0]);
			return original(...args);
		});
		try {
			const document = mustParse(
				`<svg><rect width="10" height="10"/><path id="pathological" d="M0 0${"C0 1e20 1e20 0 1e20 1e20A1e20 1e20 0 1 1 0 0".repeat(16)}"/></svg>`,
				{ flattening: { maxDepth: 26, tolerance: 0.01 }, useExpansion: { maxShapes: 1 } },
			);
			expect(codes(document)).toEqual(["use-expansion-limit-exceeded"]);
			expect(flattened).not.toContain("pathological");
		} finally {
			spy.mockRestore();
		}
	});
});
