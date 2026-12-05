import { CreateCanvasRequest } from "@sketchi/diagrams/canvas/create-contract";
import { afterEach, assert, describe, it } from "@effect/vitest";
import { Deferred, Effect, Fiber, Layer, Schema } from "effect";
import { TestClock } from "effect/testing";

import { createCanvasDiagram, DEFAULT_CANVAS_ENDPOINT } from "../src/canvas";
import { type BuiltDiagram, DiagramRecordManifest, type StoredDiagram } from "../src/contracts";
import { exitCodeForFailure } from "../src/errors";
import { DiagramStore } from "../src/store/service";
import { swappableFetch } from "./fixtures";

const canvasSpec = Schema.decodeUnknownSync(CreateCanvasRequest.fields.spec)({
	kind: "canvas",
	version: 1,
	diagramId: "universal-canvas",
	title: "Universal Canvas",
	width: 640,
	height: 360,
	accentColor: "#2563eb",
	backgroundColor: "#ffffff",
	elements: [
		{
			type: "node",
			id: "card",
			nodeId: "card",
			shape: "rectangle",
			x: 40,
			y: 40,
			width: 240,
			height: 120,
			label: "Universal Canvas",
		},
	],
	layers: [],
	layouts: [],
	zOrder: ["card"],
});

const excalidraw = {
	type: "excalidraw",
	version: 2,
	source: "https://sketchi.app",
	elements: [],
	appState: {},
	files: {},
};

function stored(diagram: BuiltDiagram): StoredDiagram {
	return {
		manifest: DiagramRecordManifest.make({
			schemaVersion: 1,
			id: diagram.id,
			type: diagram.type,
			title: diagram.title,
			revision: 1,
			authority: "canonical",
			formats: ["scene", "excalidraw"],
		}),
		authority: "canonical",
		document: diagram.document,
		revisions: [],
	};
}

function capturingStoreLayer(created: BuiltDiagram[]) {
	return Layer.merge(swappableFetch, capturingStore(created));
}

function capturingStore(created: BuiltDiagram[]) {
	return Layer.succeed(DiagramStore, {
		create: Effect.fn("sketchi.cli.canvas.testCreate")(function* (diagram) {
			created.push(diagram);
			return stored(diagram);
		}),
		edit: () => Effect.die("unused edit"),
		readPatchSource: () => Effect.die("unused readPatchSource"),
		commitPatch: () => Effect.die("unused commitPatch"),
		show: () => Effect.die("unused show"),
		list: () => Effect.die("unused list"),
		ids: () => Effect.die("unused ids"),
		replaceWithDetached: () => Effect.die("unused replaceWithDetached"),
		readRevision: () => Effect.die("unused readRevision"),
		restore: () => Effect.die("unused restore"),
		readExportSource: () => Effect.die("unused readExportSource"),
	});
}

function acceptedResponse(): Response {
	return Response.json({
		ok: true,
		status: "accepted",
		buildId: "canvas-build-1",
		normalizedSpec: canvasSpec,
		artifact: {
			artifactId: "canvas-artifact-1",
			diagramId: canvasSpec.diagramId,
			formats: [
				{ format: "scene", mimeType: "application/json" },
				{
					format: "excalidraw",
					mimeType: "application/json",
					inline: excalidraw,
				},
			],
		},
		issues: [],
	});
}

const originalFetch = globalThis.fetch;

describe("Universal Canvas public API client", () => {
	for (const stall of ["headers", "body"] as const) {
		it.effect(`bounds stalled canvas ${stall} without persisting`, () => {
			const created: BuiltDiagram[] = [];
			return Effect.gen(function* () {
				const started = yield* Deferred.make<void>();
				let signal: AbortSignal | null | undefined;
				let bodyCancelled = false;
				globalThis.fetch = (_input, init) => {
					signal = init?.signal;
					if (stall === "headers")
						return new Promise<Response>(() => {
							Deferred.doneUnsafe(started, Effect.void);
						});
					return Promise.resolve(
						new Response(
							new ReadableStream<Uint8Array>({
								pull() {
									Deferred.doneUnsafe(started, Effect.void);
								},
								cancel() {
									bodyCancelled = true;
								},
							}),
						),
					);
				};
				const fiber = yield* Effect.flip(
					createCanvasDiagram({
						endpoint: DEFAULT_CANVAS_ENDPOINT,
						spec: canvasSpec,
					}),
				).pipe(Effect.forkChild);
				yield* Deferred.await(started);
				yield* TestClock.adjust("90 seconds");
				assert.isDefined(fiber.pollUnsafe());
				const error = yield* Fiber.join(fiber);
				assert.strictEqual(error._tag, "CliCanvasError");
				if (error._tag === "CliCanvasError") {
					assert.strictEqual(error.code, "canvas_timeout");
					assert.strictEqual(exitCodeForFailure(error), 11);
				}
				assert.isTrue(stall === "headers" ? signal?.aborted : bodyCancelled);
				assert.strictEqual(created.length, 0);
			}).pipe(Effect.provide(capturingStoreLayer(created)));
		});
	}

	it.effect("rejects oversized canvas bodies before buffering or persisting", () => {
		const created: BuiltDiagram[] = [];
		let cancelled = false;
		globalThis.fetch = () =>
			Promise.resolve(
				new Response(
					new ReadableStream<Uint8Array>({
						start(controller) {
							controller.enqueue(new Uint8Array(16 * 1024 * 1024 + 1));
						},
						cancel() {
							cancelled = true;
						},
					}),
				),
			);
		return Effect.gen(function* () {
			const error = yield* Effect.flip(
				createCanvasDiagram({
					endpoint: DEFAULT_CANVAS_ENDPOINT,
					spec: canvasSpec,
				}),
			);
			assert.strictEqual(error._tag, "CliCanvasError");
			if (error._tag === "CliCanvasError") assert.strictEqual(error.code, "malformed_response");
			assert.isTrue(cancelled);
			assert.strictEqual(created.length, 0);
		}).pipe(Effect.provide(capturingStoreLayer(created)));
	});
	afterEach(() => {
		globalThis.fetch = originalFetch;
	});

	it.effect("submits CanvasSpec and preserves the validated built diagram", () => {
		const created: BuiltDiagram[] = [];
		let decodedRequest: typeof CreateCanvasRequest.Type | undefined;
		globalThis.fetch = (input, init) => {
			const request = new Request(input, init);
			return request.json().then((body) => {
				decodedRequest = Schema.decodeUnknownSync(CreateCanvasRequest, {
					errors: "all",
					reportInput: true,
				})(body);
				return acceptedResponse();
			});
		};

		return Effect.gen(function* () {
			const result = yield* createCanvasDiagram({
				endpoint: DEFAULT_CANVAS_ENDPOINT,
				spec: canvasSpec,
			});

			assert.strictEqual(result.artifactId, "canvas-artifact-1");
			assert.strictEqual(result.diagram.manifest.type, "canvas");
			assert.strictEqual(result.diagram.document.type, "canvas");
			assert.strictEqual(created.length, 1);
			assert.deepStrictEqual(decodedRequest?.options?.artifactFormats, ["scene", "excalidraw"]);
			assert.deepStrictEqual(decodedRequest?.options?.inlineArtifacts, ["excalidraw"]);
		}).pipe(Effect.provide(capturingStoreLayer(created)));
	});

	it.effect("maps a typed server rejection without committing", () => {
		const created: BuiltDiagram[] = [];
		globalThis.fetch = () =>
			Promise.resolve(
				Response.json(
					{
						ok: false,
						status: "invalid_canvas",
						issues: [
							{
								code: "invalid_canvas_geometry",
								severity: "error",
								stage: "canvas",
								ref: { kind: "diagram", path: "elements" },
								message: "Canvas geometry is invalid.",
								hint: "Correct the CanvasSpec geometry.",
							},
						],
					},
					{ status: 422 },
				),
			);

		return Effect.gen(function* () {
			const error = yield* Effect.flip(
				createCanvasDiagram({
					endpoint: DEFAULT_CANVAS_ENDPOINT,
					spec: canvasSpec,
				}),
			);

			assert.strictEqual(error._tag, "CliCanvasError");
			if (error._tag === "CliCanvasError") {
				assert.strictEqual(error.code, "canvas_rejected");
				assert.include(error.details, "http_status:422");
			}
			assert.strictEqual(created.length, 0);
		}).pipe(Effect.provide(capturingStoreLayer(created)));
	});
});
