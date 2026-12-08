import { type BuildFlowchartResult } from "../../families/flowchart/build";
import { buildResponse, type BuildRejection } from "../../build/family-build-pipeline";
import { CANVAS_LIMITS, type CanvasShapeElement, CanvasSpec } from "@sketchi/drawing";
import { Context, Effect, Schema } from "effect";
import { describe, expect, it } from "vitest";

import {
	ArtifactStorage,
	makeMemoryArtifactStorage,
	makeObjectBucketArtifactStorage,
	type ArtifactStorageShape,
	type ArtifactObjectBucket,
	type ArtifactObjectBucketObject,
} from "../../artifacts/artifact-storage";
import { buildFlowchart } from "../../build/run-family-build";
import { BuildRuntimeEnvironment, type BuildRuntimeOptions } from "../../build/host-environment";
import { getArtifact } from "../../artifacts/get-artifact";
import { createCanvas } from "../create-canvas";
import { type CreateCanvasResult } from "../create-canvas-schemas";
import { applyDiagramPatch } from "../../patch/apply-patch";
import { type ApplyDiagramPatchResult } from "../../patch/patch-schemas";

function makeTestRuntime(
	options: BuildRuntimeOptions & {
		readonly store?: ArtifactStorageShape;
	} = {},
) {
	const storage = options.store ?? makeMemoryArtifactStorage();
	const environment: Context.Service.Shape<typeof BuildRuntimeEnvironment> = {
		createId: options.createId ?? ((prefix) => `${prefix}-test`),
		...(options.pngRenderer ? { pngRenderer: options.pngRenderer } : {}),
	};
	const run = <A, E extends BuildRejection<unknown>>(
		program: Effect.Effect<A, E, ArtifactStorage | BuildRuntimeEnvironment>,
	) =>
		Effect.runPromise(
			buildResponse(program).pipe(
				Effect.provideService(ArtifactStorage, storage),
				Effect.provideService(BuildRuntimeEnvironment, environment),
			),
		);

	return {
		applyDiagramPatch: (input: unknown) => run(applyDiagramPatch(input)),
		buildFlowchart: (input: unknown) => run(buildFlowchart(input)),
		createCanvas: (input: unknown) => run(createCanvas(input)),
		getArtifact: (input: unknown) => run(getArtifact(input)),
	};
}

function createTestRuntime() {
	let id = 0;
	return makeTestRuntime({
		store: makeMemoryArtifactStorage(),
		createId: (prefix) => `${prefix}-${(id += 1)}`,
	});
}

function approvalSpec() {
	return {
		title: "Simple approval flow",
		direction: "TB",
		nodes: {
			request: "Request arrives",
			approve: "Approved?",
			done: "Done",
			revise: "Revise",
		},
		edges: [
			["request", "approve"],
			["approve", "done", "yes"],
			["approve", "revise", "no"],
		],
	};
}

function geometryCanvas(elements: CanvasSpec["elements"] = []): CanvasSpec {
	return {
		kind: "canvas",
		version: 1,
		diagramId: "geometry",
		title: "Geometry",
		width: 600,
		height: 600,
		accentColor: "#111827",
		backgroundColor: "#ffffff",
		layers: [],
		layouts: [],
		elements,
		zOrder: elements.map(({ id }) => id),
	};
}

function geometryNode(id: string, x: number, y: number): CanvasShapeElement {
	return {
		type: "node",
		id,
		nodeId: id,
		shape: "rectangle",
		x,
		y,
		width: 100,
		height: 60,
		label: id,
	};
}

function expectBuildOk(
	result: BuildFlowchartResult,
): asserts result is Extract<BuildFlowchartResult, { ok: true }> {
	if (!result.ok) {
		throw new Error(`Expected build success: ${JSON.stringify(result.issues)}`);
	}
	expect(result.ok).toBe(true);
}

function expectCanvasOk(
	result: CreateCanvasResult,
): asserts result is Extract<CreateCanvasResult, { ok: true }> {
	if (!result.ok) {
		throw new Error(`Expected canvas success: ${JSON.stringify(result.issues)}`);
	}
	expect(result.ok).toBe(true);
}

function expectPatchFailure(
	result: ApplyDiagramPatchResult,
): asserts result is Extract<ApplyDiagramPatchResult, { ok: false }> {
	expect(result.ok).toBe(false);
	if (result.ok) {
		throw new Error("Expected patch failure.");
	}
}

function parseInlineScene(value: unknown) {
	return Schema.decodeUnknownSync(CanvasSpec, {
		errors: "all",
		reportInput: true,
	})(value);
}

class MemoryBucket implements ArtifactObjectBucket {
	readonly objects = new Map<string, string | Uint8Array>();

	async get(key: string): Promise<ArtifactObjectBucketObject | null> {
		const value = this.objects.get(key);
		if (!value) {
			return null;
		}
		const bytes = typeof value === "string" ? new TextEncoder().encode(value) : value;
		return {
			size: bytes.byteLength,
			arrayBuffer: async () => toArrayBuffer(bytes),
			text: async () => (typeof value === "string" ? value : new TextDecoder().decode(value)),
		};
	}

	async put(key: string, value: string | ArrayBuffer | Uint8Array): Promise<unknown> {
		this.objects.set(key, typeof value === "string" ? value : new Uint8Array(value));
		return null;
	}
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
	const buffer = new ArrayBuffer(bytes.byteLength);
	new Uint8Array(buffer).set(bytes);
	return buffer;
}

describe("patches", () => {
	it("rejects an object-store scene whose source manifest was not published", async () => {
		const sourceRuntime = createTestRuntime();
		const built = await sourceRuntime.buildFlowchart({
			spec: approvalSpec(),
			options: { inlineArtifacts: ["scene"] },
		});
		expectBuildOk(built);
		const sourceScene = parseInlineScene(
			built.artifact.formats.find((format) => format.format === "scene")?.inline,
		);

		const bucket = new MemoryBucket();
		await bucket.put("codemode/artifact-partial/scene.json", JSON.stringify(sourceScene));
		let id = 0;
		const runtime = makeTestRuntime({
			store: makeObjectBucketArtifactStorage(bucket, { prefix: "codemode" }),
			createId: (prefix) => `${prefix}-${(id += 1)}`,
		});

		const patched = await runtime.applyDiagramPatch({
			source: { artifactId: "artifact-partial" },
			operations: [{ op: "rerouteEdges" }],
		});

		expectPatchFailure(patched);
		expect(patched.status).toBe("source_unavailable");
		expect(patched.issues).toContainEqual(
			expect.objectContaining({
				code: "patch_source_unavailable",
				message: expect.stringContaining("valid source manifest"),
			}),
		);
		expect([...bucket.objects.keys()]).toEqual(["codemode/artifact-partial/scene.json"]);
	});
});

describe("limits", () => {
	it("counts raw unknown fields and UTF-8 bytes before schema decoding", async () => {
		const scene = {
			...geometryCanvas([geometryNode("a", 0, 0)]),
			ignored: "💡".repeat(CANVAS_LIMITS.maxSerializedBytes / 4),
		};
		expect(await createTestRuntime().createCanvas({ spec: scene })).toMatchObject({
			ok: false,
			status: "limit_exceeded",
		});
		expect(
			await createTestRuntime().applyDiagramPatch({
				source: { scene },
				operations: [{ op: "setDefaultStyle", style: {} }],
			}),
		).toMatchObject({
			ok: false,
			status: "invalid_input",
			issues: [expect.objectContaining({ code: "canvas_limit_exceeded" })],
		});
	});

	it.each(["createCanvas", "applyDiagramPatch"])(
		"returns a typed rejection for deeply nested unknown fields in %s",
		async (operation) => {
			// A Date leaf selects the recursive serializer even with Node's fast path.
			let nested: unknown = new Date(0);
			for (let depth = 0; depth < 10_000; depth += 1) nested = [nested];
			const scene = {
				...geometryCanvas([geometryNode("a", 0, 0)]),
				ignored: nested,
			};
			const memory = makeMemoryArtifactStorage();
			let writes = 0;
			const store: ArtifactStorageShape = {
				...memory,
				write(input) {
					writes += 1;
					return memory.write(input);
				},
			};
			const runtime = makeTestRuntime({ store });
			const result =
				operation === "createCanvas"
					? await runtime.createCanvas({
							requestId: "deep-canvas-request",
							spec: scene,
						})
					: await runtime.applyDiagramPatch({
							source: { scene },
							operations: [{ op: "setDefaultStyle", style: {} }],
						});
			expect(result).toMatchObject({
				ok: false,
				status: "invalid_input",
				issues: [
					expect.objectContaining({
						code: "invalid_type",
						stage: "input",
						ref: {
							kind: "request",
							path: operation === "createCanvas" ? "spec" : "source.scene",
						},
					}),
				],
			});
			if (operation === "createCanvas") {
				expect(result).toMatchObject({
					buildId: "build-test",
					requestId: "deep-canvas-request",
				});
			}
			expect(writes).toBe(0);
		},
	);

	it("keeps every accepted canvas within a share link's Excalidraw elements", async () => {
		const cylinders = (count: number) =>
			geometryCanvas(
				Array.from({ length: count }, (_, index) => ({
					...geometryNode(`db-${index}`, (index % 50) * 140, Math.floor(index / 50) * 120),
					shape: "cylinder" as const,
					width: 120,
					height: 100,
					label: "DB",
				})),
			);
		const one = await createTestRuntime().createCanvas({
			spec: cylinders(1),
			options: { artifactFormats: ["excalidraw"], inlineArtifacts: ["excalidraw"] },
		});
		expectCanvasOk(one);
		const inline = one.artifact.formats[0]?.inline as { readonly elements: readonly unknown[] };
		// A labelled cylinder composes several Excalidraw elements.
		const perCylinder = inline.elements.length;
		expect(perCylinder).toBeGreaterThan(2);
		const count = Math.floor(CANVAS_LIMITS.maxExportedElements / perCylinder) + 1;
		expect(count).toBeLessThanOrEqual(CANVAS_LIMITS.maxElements);

		const result = await createTestRuntime().createCanvas({
			spec: cylinders(count),
			options: { artifactFormats: ["scene"] },
		});
		expect(result).toMatchObject({
			ok: false,
			status: "limit_exceeded",
			issues: [
				expect.objectContaining({
					code: "canvas_limit_exceeded",
					message: `Canvas exports ${count * perCylinder} Excalidraw elements, more than the ${CANVAS_LIMITS.maxExportedElements} a share link holds.`,
				}),
			],
		});
	}, 60_000);

	it("returns limit_exceeded when a patch grows a scene past the element limit", async () => {
		const result = await createTestRuntime().applyDiagramPatch({
			source: { scene: geometryCanvas([geometryNode("a", 0, 0)]) },
			operations: [
				{
					op: "insert",
					elements: Array.from({ length: CANVAS_LIMITS.maxElements }, (_, index) => ({
						type: "frame",
						id: `frame-${index}`,
						x: 0,
						y: 0,
						width: 10,
						height: 10,
					})),
				},
			],
			options: { preserveConnectivity: false, artifactFormats: ["scene"] },
		});
		expect(result).toMatchObject({
			ok: false,
			status: "limit_exceeded",
			issues: [
				expect.objectContaining({
					code: "canvas_limit_exceeded",
					message: `Canvas has ${CANVAS_LIMITS.maxElements + 1} elements, more than the ${CANVAS_LIMITS.maxElements} it may hold.`,
				}),
			],
		});
	});
});
