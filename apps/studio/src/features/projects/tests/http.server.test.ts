import { describe, expect, it } from "@effect/vitest";
import { Effect, Layer, Predicate, Schema } from "effect";
import { CanvasSpec } from "@sketchi/drawing";
import { convertSceneToExcalidraw } from "@sketchi/drawing/excalidraw";
import { makeObjectBucketArtifactStorage } from "@sketchi/diagrams/build";
import {
	ArtifactStorage,
	BuildRuntimeEnvironment,
	buildFlowchart,
	buildResponse,
	makeMemoryArtifactStorage,
	StoredFlowchartDocumentSchema,
} from "@sketchi/diagrams/flowchart";
import { vi } from "vitest";

import { HttpServerRequest, HttpServerResponse } from "effect/http";
import { makeIsoDateString, makeStudioRecordId } from "../contracts";
import { makeStudioObjectStoreLayer, type StudioObjectBucketBody } from "../bucket.server";
import { MemoryStudioObjectBucket } from "./memory-bucket";
import {
	makeStudioRecordFactoryLayer,
	StudioProjectsLive,
	studioDrawingKey,
	studioProjectRecordKey,
} from "../service.server";
import { makeStudioSessionServiceLayer } from "../session.server";
import { StudioSourceArtifactError } from "../errors.server";
import {
	StudioSourceArtifactStore,
	type StudioSourceArtifactStoreShape,
} from "../source-artifacts.server";
import { studioHttp } from "../http.server";
import { StudioFlowchartCanvasEditsLive } from "../flowchart-canvas-edits.server";
import { STUDIO_DRAWING_MAX_BYTES } from "../http-api";

class TestSourceArtifacts implements StudioSourceArtifactStoreShape {
	readonly artifacts = new Map<string, { diagramId: string; title: string }>();

	load(artifactId: string) {
		const artifact = this.artifacts.get(artifactId);
		if (!artifact) {
			return Effect.fail(
				StudioSourceArtifactError.make({
					artifactId,
					code: "not_found",
					message: `Playground artifact "${artifactId}" is not available for Studio persistence.`,
					status: 404,
				}),
			);
		}

		return Effect.succeed(artifact);
	}
}

function createTestServer<
	SourceArtifacts extends StudioSourceArtifactStoreShape = TestSourceArtifacts,
>(
	bucket = new MemoryStudioObjectBucket(),
	sourceArtifacts: SourceArtifacts = new TestSourceArtifacts() as unknown as SourceArtifacts,
	overrides: {
		createId?: (kind: "dia" | "proj") => string;
		now?: () => string;
	} = {},
) {
	const artifactStorage = makeMemoryArtifactStorage();
	let builds = 0;
	let revisions = 0;
	const artifactBuilds = Layer.mergeAll(
		Layer.succeed(ArtifactStorage, artifactStorage),
		Layer.succeed(BuildRuntimeEnvironment, {
			createId: (prefix) => `${prefix}-test-${builds++}`,
		}),
	);
	const dependencies = Layer.mergeAll(
		StudioFlowchartCanvasEditsLive.pipe(Layer.provideMerge(artifactBuilds)),
		makeStudioObjectStoreLayer(bucket),
		Layer.succeed(StudioSourceArtifactStore, sourceArtifacts),
		makeStudioRecordFactoryLayer({
			createId: (kind) =>
				makeStudioRecordId(
					kind === "rev"
						? `rev_test_${revisions++}`
						: (
								overrides.createId ??
								((recordKind) => (recordKind === "proj" ? "proj_test" : "dia_test"))
							)(kind),
				),
			now: Effect.sync(() => makeIsoDateString(overrides.now?.() ?? "2026-07-20T02:00:00.000Z")),
		}),
		makeStudioSessionServiceLayer({ createSessionId: () => "anon_abcdefghijklmnop" }),
	);
	const appLayer = StudioProjectsLive.pipe(Layer.provideMerge(dependencies));
	const run = (request: Request) =>
		Effect.runPromise(
			Effect.scoped(
				Effect.gen(function* () {
					const handler = yield* studioHttp;
					const response = yield* handler.pipe(
						Effect.provideService(
							HttpServerRequest.HttpServerRequest,
							HttpServerRequest.fromWeb(request),
						),
					);
					return HttpServerResponse.toWeb(response);
				}),
			).pipe(Effect.provide(appLayer)),
			{ signal: request.signal },
		);
	return {
		artifactStorage,
		bucket,
		server: {
			handleCreateFromArtifactRequest: run,
			handleGetDiagramRequest: (request: Request, _id: string) => run(request),
			handleGetProjectRequest: (request: Request, _id: string) => run(request),
			handleListProjectsRequest: run,
			handleGetDrawingRequest: (request: Request, _id: string) => run(request),
			handleSaveDrawingRequest: (request: Request, _id: string) => run(request),
		},
		sourceArtifacts,
	};
}

function postRequest(
	url: string,
	body: unknown,
	headers: HeadersInit = {},
	signal?: AbortSignal,
): Request {
	return new Request(url, {
		body: JSON.stringify(body),
		headers: {
			"Content-Type": "application/json",
			...headers,
		},
		method: "POST",
		...(signal ? { signal } : {}),
	});
}

function requestWithSession(url: string, sessionId: string): Request {
	return new Request(url, {
		headers: { Cookie: `sketchi_studio_session=${sessionId}` },
	});
}

function nestedString(value: unknown, parentKey: string, childKey: string): string {
	if (Predicate.isObject(value)) {
		const parent = value[parentKey];
		if (Predicate.isObject(parent) && typeof parent[childKey] === "string") {
			return parent[childKey];
		}
	}
	throw new Error(`Response did not contain ${parentKey}.${childKey}.`);
}

describe("Studio project HTTP runtime edge", () => {
	it("keeps ownership failures concealed behind the existing 404 contract", async () => {
		const firstSession = "anon_abcdefghijklmnop";
		const secondSession = "anon_qrstuvwxyzabcdef";
		const { server, sourceArtifacts } = createTestServer();
		sourceArtifacts.artifacts.set("artifact-isolated", {
			diagramId: "isolated-flow",
			title: "Isolated Studio project",
		});
		const createResponse = await server.handleCreateFromArtifactRequest(
			postRequest(
				"https://studio.test/api/studio/projects/from-artifact",
				{ artifactId: "artifact-isolated" },
				{ Cookie: `sketchi_studio_session=${firstSession}` },
			),
		);
		const created: unknown = await createResponse.json();
		const projectId = nestedString(created, "project", "id");
		const diagramId = nestedString(created, "diagram", "id");

		const deniedProject = await server.handleGetProjectRequest(
			requestWithSession(`https://studio.test/api/studio/projects/${projectId}`, secondSession),
			projectId,
		);
		const deniedDiagram = await server.handleGetDiagramRequest(
			requestWithSession(`https://studio.test/api/studio/diagrams/${diagramId}`, secondSession),
			diagramId,
		);

		expect(deniedProject.status).toBe(404);
		expect(deniedDiagram.status).toBe(404);
		await expect(deniedProject.json()).resolves.toMatchObject({
			code: "not_found",
			message: "Studio project was not found for this session.",
			ok: false,
		});
	});

	it("removes the records a cancelled Create already wrote and keeps unrelated objects", async () => {
		const controller = new AbortController();
		const secondWriteStarted = Promise.withResolvers<void>();
		const releaseSecondWrite = Promise.withResolvers<void>();
		let writes = 0;
		class StallingBucket extends MemoryStudioObjectBucket {
			override async put(key: string, value: StudioObjectBucketBody) {
				const metadata = await super.put(key, value);
				writes += 1;
				if (writes === 2) {
					// R2 cannot abort a put, so the request is cancelled while this one is in flight.
					secondWriteStarted.resolve();
					await releaseSecondWrite.promise;
				}
				return metadata;
			}
		}
		const bucket = new StallingBucket();
		bucket.objects.set("unrelated.json", "preserved");
		const { server, sourceArtifacts } = createTestServer(bucket);
		sourceArtifacts.artifacts.set("artifact-cancelled", { diagramId: "flow", title: "Cancelled" });
		const response = server.handleCreateFromArtifactRequest(
			postRequest(
				"https://studio.test/api/studio/projects/from-artifact",
				{ artifactId: "artifact-cancelled" },
				{},
				controller.signal,
			),
		);

		await secondWriteStarted.promise;
		expect(bucket.objects.size).toBe(3);
		controller.abort();
		releaseSecondWrite.resolve();

		await expect(response).rejects.toThrow("All fibers interrupted without error");
		expect(writes).toBe(2);
		expect([...bucket.objects]).toEqual([["unrelated.json", "preserved"]]);
	});
});

describe("Studio drawing Save", () => {
	const sessionId = "anon_abcdefghijklmnop";
	const cookie = { Cookie: `sketchi_studio_session=${sessionId}` };
	const drawingUrl = "https://studio.test/api/studio/diagrams/dia_saved/drawing";
	// A diagram's first revision is created with it; this server names it rev_test_0.
	const saveUrl = (openedRevision = "rev_test_0") =>
		`${drawingUrl}?openedRevision=${openedRevision}`;
	const recordKey = "studio/diagrams/dia_saved.json";
	const savedRevision = (bucket: MemoryStudioObjectBucket) => {
		const record = JSON.parse(String(bucket.objects.get(recordKey))) as {
			drawingRevision: string;
		};
		return record.drawingRevision;
	};
	const storedDrawing = (bucket: MemoryStudioObjectBucket) =>
		JSON.parse(
			String(bucket.objects.get(studioDrawingKey("dia_saved", savedRevision(bucket)))),
		) as unknown;
	const drawing = {
		appState: { viewBackgroundColor: "#fffdf8" },
		elements: [{ id: "box", type: "rectangle", version: 3, x: 10, y: 20 }],
		files: {},
	};

	function putDrawing(body: unknown, headers: HeadersInit = cookie, url = saveUrl()): Request {
		return new Request(url, {
			body: typeof body === "string" ? body : JSON.stringify(body),
			headers: { "Content-Type": "application/json", ...headers },
			method: "PUT",
		});
	}

	async function savedDiagram() {
		let tick = 0;
		const test = createTestServer(new MemoryStudioObjectBucket(), new TestSourceArtifacts(), {
			createId: (kind) => (kind === "proj" ? "proj_saved" : "dia_saved"),
			now: () => `2026-07-20T02:00:0${tick++}.000Z`,
		});
		test.sourceArtifacts.artifacts.set("artifact-saved", { diagramId: "flow", title: "Saved" });
		const created = await test.server.handleCreateFromArtifactRequest(
			postRequest(
				"https://studio.test/api/studio/projects/from-artifact",
				{ artifactId: "artifact-saved" },
				cookie,
			),
		);
		expect(created.status).toBe(200);
		return test;
	}

	it("publishes Create only after complete metadata and conceals prepublication reads", async () => {
		const bucket = new MemoryStudioObjectBucket();
		const beforePublish = Promise.withResolvers<void>();
		const publish = Promise.withResolvers<void>();
		const original = bucket.put.bind(bucket);
		vi.spyOn(bucket, "put").mockImplementation(async (key, value) => {
			if (key === studioProjectRecordKey("proj_saved")) {
				beforePublish.resolve();
				await publish.promise;
			}
			return original(key, value);
		});
		const { server, sourceArtifacts } = createTestServer(bucket, new TestSourceArtifacts(), {
			createId: (kind) => (kind === "proj" ? "proj_saved" : "dia_saved"),
		});
		sourceArtifacts.artifacts.set("artifact-saved", { diagramId: "flow", title: "Saved" });
		const creating = server.handleCreateFromArtifactRequest(
			postRequest(
				"https://studio.test/api/studio/projects/from-artifact",
				{ artifactId: "artifact-saved" },
				cookie,
			),
		);
		await beforePublish.promise;
		const hiddenDiagram = await server.handleGetDiagramRequest(
			requestWithSession("https://studio.test/api/studio/diagrams/dia_saved", sessionId),
			"dia_saved",
		);
		const hiddenProject = await server.handleGetProjectRequest(
			requestWithSession("https://studio.test/api/studio/projects/proj_saved", sessionId),
			"proj_saved",
		);
		const list = await server.handleListProjectsRequest(
			requestWithSession("https://studio.test/api/studio/projects", sessionId),
		);
		expect(hiddenDiagram.status).toBe(404);
		expect(hiddenProject.status).toBe(404);
		expect(await list.json()).toMatchObject({ projects: [] });
		publish.resolve();
		expect((await creating).status).toBe(200);
		const visible = await server.handleGetDiagramRequest(
			requestWithSession("https://studio.test/api/studio/diagrams/dia_saved", sessionId),
			"dia_saved",
		);
		expect(visible.status).toBe(200);
	});

	it("conceals a failed Create even when the final write committed and compensation cannot remove its project", async () => {
		const bucket = new MemoryStudioObjectBucket();
		const put = bucket.put.bind(bucket),
			remove = bucket.delete.bind(bucket);
		vi.spyOn(bucket, "put").mockImplementation(async (key, value) => {
			const metadata = await put(key, value);
			if (key === studioProjectRecordKey("proj_saved")) throw new Error("commit response lost");
			return metadata;
		});
		vi.spyOn(bucket, "delete").mockImplementation(async (key) => {
			if (key === studioProjectRecordKey("proj_saved")) throw new Error("cleanup denied");
			return remove(key);
		});
		const { server, sourceArtifacts } = createTestServer(bucket, new TestSourceArtifacts(), {
			createId: (kind) => (kind === "proj" ? "proj_saved" : "dia_saved"),
		});
		sourceArtifacts.artifacts.set("artifact-saved", { diagramId: "flow", title: "Saved" });
		expect(
			(
				await server.handleCreateFromArtifactRequest(
					postRequest(
						"https://studio.test/api/studio/projects/from-artifact",
						{ artifactId: "artifact-saved" },
						cookie,
					),
				)
			).status,
		).toBe(500);
		expect(bucket.objects.has(studioProjectRecordKey("proj_saved"))).toBe(true);
		expect(
			(
				await server.handleGetProjectRequest(
					requestWithSession("https://studio.test/api/studio/projects/proj_saved", sessionId),
					"proj_saved",
				)
			).status,
		).toBe(404);
		expect(
			(
				await server.handleGetDiagramRequest(
					requestWithSession("https://studio.test/api/studio/diagrams/dia_saved", sessionId),
					"dia_saved",
				)
			).status,
		).toBe(404);
	});

	it("keeps the previous record and drawing when the new drawing write is rejected", async () => {
		const { bucket, server } = await savedDiagram();
		expect((await server.handleSaveDrawingRequest(putDrawing(drawing), "dia_saved")).status).toBe(
			200,
		);
		const metadataBefore = new Map(bucket.metadata);
		const bytesBefore = new Map(bucket.objects);
		const write = vi.spyOn(bucket, "put").mockRejectedValue(new Error("R2 write rejected"));
		const rejected = {
			...drawing,
			elements: [{ id: "rejected", type: "text", text: "NOT SAVED" }],
		};
		const result = await server.handleSaveDrawingRequest(
			putDrawing(rejected, cookie, saveUrl(savedRevision(bucket))),
			"dia_saved",
		);
		expect(result.status).toBe(500);
		expect(write.mock.calls.map(([key]) => key)).toEqual([
			studioDrawingKey("dia_saved", "rev_test_2"),
		]);
		const read = await server.handleGetDrawingRequest(
			requestWithSession(drawingUrl, sessionId),
			"dia_saved",
		);
		expect(await read.json()).toMatchObject({ ok: true, drawing });
		expect(bucket.objects).toEqual(bytesBefore);
		expect(bucket.metadata).toEqual(metadataBefore);
	});

	it("keeps record and drawing from one save when a write's response is lost after it commits", async () => {
		const { bucket, server } = await savedDiagram();
		const put = bucket.put.bind(bucket);
		const readBack = async () => {
			const read = await server.handleGetDrawingRequest(
				requestWithSession(drawingUrl, sessionId),
				"dia_saved",
			);
			return ((await read.json()) as { drawing: unknown }).drawing;
		};
		const lost = vi.spyOn(bucket, "put").mockImplementation(async (key, value, options) => {
			const metadata = await put(key, value, options);
			if (key !== recordKey) throw new Error("response lost after commit");
			return metadata;
		});
		expect((await server.handleSaveDrawingRequest(putDrawing(drawing), "dia_saved")).status).toBe(
			500,
		);
		expect(savedRevision(bucket)).toBe("rev_test_0");
		const notFound = await server.handleGetDrawingRequest(
			requestWithSession(drawingUrl, sessionId),
			"dia_saved",
		);
		expect(notFound.status).toBe(404);

		lost.mockImplementation(async (key, value, options) => {
			const metadata = await put(key, value, options);
			if (key === recordKey) throw new Error("response lost after commit");
			return metadata;
		});
		expect((await server.handleSaveDrawingRequest(putDrawing(drawing), "dia_saved")).status).toBe(
			500,
		);
		expect(await readBack()).toEqual(drawing);
		const details = await server.handleGetDiagramRequest(
			requestWithSession("https://studio.test/api/studio/diagrams/dia_saved", sessionId),
			"dia_saved",
		);
		expect(await details.json()).toMatchObject({
			diagram: {
				savedAt: bucket.metadata
					.get(studioDrawingKey("dia_saved", savedRevision(bucket)))
					?.uploaded.toISOString(),
			},
		});
	});

	it("refuses a save from an editor opened before another save, even when both run at once", async () => {
		const { bucket, server } = await savedDiagram();
		const first = { ...drawing, elements: [{ id: "first", type: "rectangle", x: 1, y: 1 }] };
		const second = { ...drawing, elements: [{ id: "second", type: "rectangle", x: 2, y: 2 }] };
		const raced = await Promise.all(
			[first, second].map(async (body) => ({
				body,
				status: (await server.handleSaveDrawingRequest(putDrawing(body), "dia_saved")).status,
			})),
		);
		expect(raced.map(({ status }) => status).sort((left, right) => left - right)).toEqual([
			200, 409,
		]);
		expect(storedDrawing(bucket)).toEqual(raced.find(({ status }) => status === 200)?.body);

		const stale = await server.handleSaveDrawingRequest(putDrawing(drawing), "dia_saved");
		expect(stale.status).toBe(409);
		expect(await stale.json()).toMatchObject({ code: "conflict" });
		const current = await server.handleSaveDrawingRequest(
			putDrawing(drawing, cookie, saveUrl(savedRevision(bucket))),
			"dia_saved",
		);
		expect(current.status).toBe(200);
		expect(storedDrawing(bucket)).toEqual(drawing);
		expect([...bucket.objects.keys()].filter((key) => key.startsWith("studio/drawings/"))).toEqual([
			studioDrawingKey("dia_saved", savedRevision(bucket)),
		]);
	});

	it("refuses another session's Save and keeps the drawing", async () => {
		const { bucket, server } = await savedDiagram();
		await server.handleSaveDrawingRequest(putDrawing(drawing), "dia_saved");

		const other = await server.handleSaveDrawingRequest(
			putDrawing(
				{ ...drawing, elements: [] },
				{ Cookie: "sketchi_studio_session=anon_zyxwvutsrqponmlk" },
			),
			"dia_saved",
		);
		expect(other.status).toBe(404);
		expect(storedDrawing(bucket)).toEqual(drawing);
	});

	it("moves a flowchart's document with the canvas only when its render reproduces the canvas", async () => {
		const test = createTestServer(new MemoryStudioObjectBucket(), new TestSourceArtifacts(), {
			createId: (kind) => (kind === "proj" ? "proj_saved" : "dia_saved"),
		});
		const artifacts = test.artifactStorage;
		const readFormat = (artifactId: string, format: "document" | "scene") =>
			Effect.runPromise(
				artifacts.read(artifactId, format).pipe(Effect.map((stored) => stored?.data)),
			);
		const built = await Effect.runPromise(
			buildResponse(
				buildFlowchart({
					spec: {
						title: "Ship an order",
						nodes: { take: "Take the order", pack: "Pack the box", ship: "Ship the box" },
						edges: [
							["take", "pack"],
							["pack", "ship"],
						],
					},
				}),
			).pipe(
				Effect.provideService(ArtifactStorage, artifacts),
				Effect.provideService(BuildRuntimeEnvironment, { createId: (kind) => `${kind}-built` }),
			),
		);
		if (!built.ok) throw new Error(JSON.stringify(built.issues));
		const generated = built.artifact.artifactId;
		test.sourceArtifacts.artifacts.set(generated, { diagramId: "ship", title: "Ship an order" });
		await test.server.handleCreateFromArtifactRequest(
			postRequest(
				"https://studio.test/api/studio/projects/from-artifact",
				{ artifactId: generated },
				cookie,
			),
		);
		const opened = convertSceneToExcalidraw(
			Schema.decodeUnknownSync(CanvasSpec)(await readFormat(generated, "scene")),
		).elements;
		const take = opened.find((element) => element.id === "node:take");
		const pack = opened.find((element) => element.id === "node:pack");
		const ship = opened.find((element) => element.id === "node:ship");
		const right = Math.max(
			...opened.map((element) => Number(element["x"]) + Number(element["width"] ?? 0)),
		);
		const dropped = { x: right + 200, y: Number(pack?.["y"]) };
		const withStep = (
			elements: readonly Record<string, unknown>[],
			id: string,
			change: Record<string, unknown>,
		) => elements.map((element) => (element["id"] === id ? { ...element, ...change } : element));
		const canvas = { appState: {}, elements: withStep(opened, "node:pack", dropped), files: {} };
		const save = async (body: { elements: readonly Record<string, unknown>[] }) => {
			const response = await test.server.handleSaveDrawingRequest(
				putDrawing(body, cookie, saveUrl(savedRevision(test.bucket))),
				"dia_saved",
			);
			expect(response.status).toBe(200);
			expect(storedDrawing(test.bucket)).toEqual(body);
			return nestedString(await response.json(), "diagram", "artifactId");
		};

		const pinned = await save(canvas);
		expect(pinned).not.toBe(generated);
		const document = Schema.decodeUnknownSync(StoredFlowchartDocumentSchema)(
			await readFormat(pinned, "document"),
		);
		expect(document.spec.nodes["pack"]).toMatchObject({ position: dropped });
		expect(document.spec.nodes["take"]).not.toHaveProperty("position");
		expect(await save(canvas)).toBe(pinned);

		// Each case starts from the undragged canvas, so the drag is the edit read.
		const dragged = async (elements: readonly Record<string, unknown>[]) => {
			const before = await save(canvas);
			return { after: await save({ ...canvas, elements }), before };
		};
		const shipDropped = { x: right + 200, y: Number(ship?.["y"]) + 200 };
		const shipDrag = withStep(canvas.elements, "node:ship", shipDropped);
		const plainDrag = await dragged(shipDrag);
		expect(plainDrag.after).not.toBe(plainDrag.before);

		// The same drag plus a change the document cannot hold saves only the drawing.
		const unmapped = [
			withStep(canvas.elements, "node:ship", { ...shipDropped, strokeColor: "#e03131" }),
			withStep(canvas.elements, "node:ship", { ...shipDropped, strokeWidth: 1 }),
			withStep(canvas.elements, "node:ship", { ...shipDropped, roughness: 0 }),
			withStep(canvas.elements, "node:ship", { ...shipDropped, opacity: 99 }),
			withStep(canvas.elements, "node:ship", { ...shipDropped, angle: 0.3 }),
			withStep(canvas.elements, "node:ship", {
				...shipDropped,
				width: Number(ship?.["width"]) + 120,
			}),
			// The pinned layout moves the step it was dropped onto.
			withStep(canvas.elements, "node:ship", { x: Number(take?.["x"]), y: Number(take?.["y"]) }),
			[
				...withStep(canvas.elements, "node:ship", shipDropped),
				{ id: "note", type: "text", text: "Ask finance", x: 0, y: 0, width: 80, height: 20 },
			],
		];
		for (const [index, elements] of unmapped.entries()) {
			const { after, before } = await dragged(elements);
			expect(after, `case ${index}`).toBe(before);
		}

		// Neither a failed flowchart edit nor an unreadable last drawing blocks the save.
		const unavailable = makeObjectBucketArtifactStorage({
			put: async () => {
				throw new Error("R2 down");
			},
		} as unknown as Parameters<typeof makeObjectBucketArtifactStorage>[0]);
		const before = await save(canvas);
		const write = vi.spyOn(artifacts, "write").mockImplementation(unavailable.write);
		expect(await save({ ...canvas, elements: shipDrag })).toBe(before);
		expect(write).toHaveBeenCalled();
		write.mockRestore();
		test.bucket.objects.set(studioDrawingKey("dia_saved", savedRevision(test.bucket)), "{not json");
		await save(canvas);
	});

	it("rejects a drawing over the size limit before reading it", async () => {
		const { server } = await savedDiagram();
		const request = putDrawing(drawing, {
			...cookie,
			"Content-Length": String(STUDIO_DRAWING_MAX_BYTES + 1),
		});
		const body = request.body;
		if (!body) throw new Error("Missing drawing request body");
		const read = vi.spyOn(body, "getReader");
		const response = await server.handleSaveDrawingRequest(request, "dia_saved");
		expect(read).not.toHaveBeenCalled();
		expect(response.status).toBe(400);
		expect(await response.json()).toMatchObject({ message: "The drawing is too large to save." });
	});
	it("bounds actual UTF-8 drawing bytes when Content-Length is absent", async () => {
		const { bucket, server } = await savedDiagram();
		const request = putDrawing("é".repeat(STUDIO_DRAWING_MAX_BYTES / 2 + 1));
		expect(request.headers.has("content-length")).toBe(false);
		const response = await server.handleSaveDrawingRequest(request, "dia_saved");
		expect(response.status).toBe(400);
		expect(await response.json()).toMatchObject({
			code: "invalid_input",
			message: "The drawing is too large to save.",
		});
		expect([...bucket.objects.keys()].some((key) => key.startsWith("studio/drawings/"))).toBe(
			false,
		);
	});
	it("stops and cancels the actual chunked body at the native byte limit before decoding or writing", async () => {
		const { bucket, server } = await savedDiagram();
		let pulls = 0,
			cancelled = false;
		const body = new ReadableStream<Uint8Array>(
			{
				pull(controller) {
					pulls++;
					controller.enqueue(new Uint8Array(STUDIO_DRAWING_MAX_BYTES / 2 + 1));
				},
				cancel() {
					cancelled = true;
				},
			},
			{ highWaterMark: 0 },
		);
		const init: RequestInit & { duplex: "half" } = {
			method: "PUT",
			headers: { ...cookie, "content-type": "application/json" },
			body,
			duplex: "half",
		};
		const response = await server.handleSaveDrawingRequest(
			new Request(saveUrl(), init),
			"dia_saved",
		);
		expect(response.status).toBe(400);
		expect(await response.json()).toMatchObject({
			code: "invalid_input",
			message: "The drawing is too large to save.",
		});
		expect(pulls).toBe(2);
		expect(cancelled).toBe(true);
		expect([...bucket.objects.keys()].some((key) => key.startsWith("studio/drawings/"))).toBe(
			false,
		);
	});
});
