import { type BuildFlowchartResult } from "../../families/flowchart/build";
import { FLOWCHART_MAX_NODES } from "../../families/flowchart/document/diagram-schemas";
import { flowchartEditsFromExcalidraw, StoredFlowchartDocumentSchema } from "../../flowchart";
import { ExcalidrawFile, type ExcalidrawElement } from "@sketchi/drawing/excalidraw";
import { getArtifact } from "../../artifacts/get-artifact";
import { makeBuildIconCatalog } from "../../icons/node-logos";
import { buildResponse, type BuildRejection } from "../family-build-pipeline";
import { Context, Effect, Schema } from "effect";
import { describe, expect, it } from "vitest";

import {
	ArtifactStorage,
	ArtifactStorageError,
	makeMemoryArtifactStorage,
	makeObjectBucketArtifactStorage,
	type ArtifactStorageShape,
	type ArtifactObjectBucket,
	type ArtifactObjectBucketObject,
} from "../../artifacts/artifact-storage";
import { buildFlowchart } from "../run-family-build";
import { editFlowchart } from "../edit-flowchart";
import { BuildRuntimeEnvironment, type BuildRuntimeOptions } from "../host-environment";

function makeTestRuntime(
	options: BuildRuntimeOptions & {
		readonly store?: ArtifactStorageShape;
	} = {},
) {
	const storage = options.store ?? makeMemoryArtifactStorage();
	const environment: Context.Service.Shape<typeof BuildRuntimeEnvironment> = {
		createId: options.createId ?? ((prefix) => `${prefix}-test`),
		...(options.icons ? { icons: options.icons } : {}),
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
		buildFlowchart: (input: unknown) => run(buildFlowchart(input)),
		editFlowchart: (input: unknown) => run(editFlowchart(input)),
		getArtifact: (input: unknown) => run(getArtifact(input)),
	};
}

function createTestRuntime(options: BuildRuntimeOptions = {}) {
	let id = 0;
	return makeTestRuntime({
		...options,
		store: makeMemoryArtifactStorage(),
		createId: (prefix) => `${prefix}-${(id += 1)}`,
	});
}

async function readStoredFlowchart(
	runtime: ReturnType<typeof createTestRuntime>,
	artifactId: string,
) {
	const stored = await runtime.getArtifact({ artifactId, format: "document", inline: true });
	const canvas = await runtime.getArtifact({ artifactId, format: "excalidraw", inline: true });
	if (!stored.ok || !canvas.ok) throw new Error("Expected both stored artifacts");
	return {
		document: Schema.decodeUnknownSync(StoredFlowchartDocumentSchema)(stored.inline).spec,
		elements: Schema.decodeUnknownSync(ExcalidrawFile)(canvas.inline).elements,
	};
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

function linearFlowchartSpec(nodeCount: number) {
	const ids = Array.from({ length: nodeCount }, (_, index) => `node-${index}`);
	return {
		title: `Linear flow with ${nodeCount} nodes`,
		nodes: Object.fromEntries(ids.map((id, index) => [id, `Concrete operation ${index}`])),
		edges: ids.slice(0, -1).map((id, index) => [id, ids[index + 1] ?? id] as [string, string]),
	};
}

function expectBuildFailure(
	result: BuildFlowchartResult,
): asserts result is Extract<BuildFlowchartResult, { ok: false }> {
	expect(result.ok).toBe(false);
	if (result.ok) {
		throw new Error("Expected build failure.");
	}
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

class FailingPngBucket extends MemoryBucket {
	override async put(key: string, value: string | ArrayBuffer | Uint8Array): Promise<unknown> {
		if (key.endsWith("/png.png")) {
			throw new Error("png write failed");
		}

		return super.put(key, value);
	}
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
	const buffer = new ArrayBuffer(bytes.byteLength);
	new Uint8Array(buffer).set(bytes);
	return buffer;
}

describe("artifact storage", () => {
	it("fails the build without exposing the artifact id when a format write fails", async () => {
		const bucket = new FailingPngBucket();
		let id = 0;
		const runtime = makeTestRuntime({
			store: makeObjectBucketArtifactStorage(bucket, {
				prefix: "codemode",
			}),
			createId: (prefix) => `${prefix}-${(id += 1)}`,
			pngRenderer: {
				renderPng: () => Effect.succeed(new Uint8Array([137, 80, 78, 71])),
			},
		});

		const built = await runtime.buildFlowchart({
			spec: approvalSpec(),
			options: { artifactFormats: ["scene", "png"] },
		});

		expectBuildFailure(built);
		expect(built.status).toBe("storage_failed");
		expect(bucket.objects.has("codemode/artifact-2/png.png")).toBe(false);
		// The manifest goes up with its formats, so it can land beside a failed
		// format; the id never reaches a caller, so no reader can resolve it.
		expect(JSON.stringify(built)).not.toContain("artifact-2");
	});
});

describe("editFlowchart", () => {
	it("round-trips flowchart edits made on an exported Excalidraw canvas", async () => {
		const svg =
			'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M2 2h20v20H2z"/></svg>';
		const runtime = createTestRuntime({
			icons: makeBuildIconCatalog({
				icons: [
					{
						slug: "postgresql",
						name: "PostgreSQL",
						collection: "simple-icons",
						svgPath: "",
						aliases: [],
						keywords: [],
						bytes: svg.length,
						colorMode: "mono-dark",
						viewBox: { minX: 0, minY: 0, width: 24, height: 24 },
					},
				],
				loadSvg: () => Effect.succeed(svg),
				slugLookup: "",
			}),
		});
		const build = await runtime.buildFlowchart({
			spec: {
				title: "Review an application",
				logos: "exact",
				lanes: { intake: "Intake", review: "Review" },
				nodes: {
					request: {
						label: "Receive a completed application from the customer",
						lane: "intake",
						note: "By post",
					},
					prepare: { label: "Prepare a case file", lane: "intake" },
					print: {
						label: "Read from PostgreSQL",
						lane: "intake",
						shape: "database",
						icon: "postgresql",
						note: "Application records",
					},
					check: { label: "Check the application", lane: "review" },
					file: { label: "File the decision", lane: "review" },
					notify: { label: "Notify the customer", lane: "review", note: "Same day" },
				},
				edges: [
					["request", "prepare", "Ready"],
					["prepare", "print"],
					["print", "check"],
					["check", "file"],
					["file", "notify"],
					["prepare", "notify"],
					["prepare", "check"],
					["request", "notify", "Later"],
				],
			},
		});
		if (!build.ok) throw new Error(JSON.stringify(build.issues));
		const read = (artifactId: string) => readStoredFlowchart(runtime, artifactId);
		const { document, elements } = await read(build.artifact.artifactId);
		expect(flowchartEditsFromExcalidraw(document, elements)).toEqual({
			edits: [],
			unrecognizedElements: [],
		});
		const step = (canvas: readonly ExcalidrawElement[], id: string) => {
			const element = canvas.find((candidate) => candidate.id === `node:${id}`);
			if (!element) throw new Error(`Expected step ${id}`);
			return {
				x: Number(element["x"]),
				y: Number(element["y"]),
				width: Number(element["width"]),
				height: Number(element["height"]),
			};
		};
		const requestBox = step(elements, "request");
		const position = { x: requestBox.x, y: requestBox.y };
		const drag = flowchartEditsFromExcalidraw(
			document,
			elements.map((element) => {
				if (element.id === "node:prepare") return { ...element, ...position };
				if (element.id === "node:request") return { ...element, x: requestBox.x + 0.5 };
				return element;
			}),
		);
		expect(drag).toEqual({
			edits: [{ op: "set", nodes: { prepare: { position } } }],
			unrecognizedElements: [],
		});
		const moved = await runtime.editFlowchart({
			artifactId: build.artifact.artifactId,
			edits: drag.edits,
		});
		if (!moved.ok) throw new Error(JSON.stringify(moved.issues));
		const movedCanvas = await read(moved.artifact.artifactId);
		const movedBox = step(movedCanvas.elements, "prepare");
		expect(movedBox).toMatchObject(position);
		const relabeled = await runtime.editFlowchart({
			artifactId: moved.artifact.artifactId,
			edits: [{ op: "set", nodes: { request: { label: "Receive the signed application" } } }],
		});
		if (!relabeled.ok) throw new Error(JSON.stringify(relabeled.issues));
		const relabeledCanvas = await read(relabeled.artifact.artifactId);
		expect(step(relabeledCanvas.elements, "prepare")).toEqual(movedBox);
		const boxes = Object.keys(relabeledCanvas.document.nodes).map((id) =>
			step(relabeledCanvas.elements, id),
		);
		for (const [index, box] of boxes.entries()) {
			for (const other of boxes.slice(index + 1)) {
				expect(
					box.x < other.x + other.width &&
						other.x < box.x + box.width &&
						box.y < other.y + other.height &&
						other.y < box.y + box.height,
				).toBe(false);
			}
		}
		const reassigned = await runtime.editFlowchart({
			artifactId: relabeled.artifact.artifactId,
			edits: [{ op: "set", nodes: { prepare: { lane: "review" } } }],
		});
		if (!reassigned.ok) throw new Error(JSON.stringify(reassigned.issues));
		const reassignedCanvas = await read(reassigned.artifact.artifactId);
		expect(reassignedCanvas.document.nodes.prepare).toMatchObject({ lane: "review", position });
		expect(step(reassignedCanvas.elements, "prepare")).toMatchObject(position);
		const unpinned = await runtime.editFlowchart({
			artifactId: reassigned.artifact.artifactId,
			edits: [{ op: "set", nodes: { prepare: { position: null } } }],
		});
		if (!unpinned.ok) throw new Error(JSON.stringify(unpinned.issues));
		expect((await read(unpinned.artifact.artifactId)).document.nodes.prepare).not.toHaveProperty(
			"position",
		);

		const reviewLane = elements.find(({ id }) => id === "lane:review");
		if (!reviewLane) throw new Error("Expected the review lane");
		const inReview = {
			x: Number(reviewLane["x"]) + Number(reviewLane["width"]) / 2 - 50,
			y: Number(reviewLane["y"]) + Number(reviewLane["height"]) / 2 - 25,
		};
		const deleted = new Set([
			"description:notify",
			"node:print",
			"label:print",
			"edge:prepare->print",
			"edge:print->check",
			"edge:prepare->check",
			"node:file",
			"label:file",
		]);
		const orphaned = elements.filter(
			({ id }) =>
				id === "node-print-icon" ||
				id === "description:print" ||
				id.startsWith("node:print:stroke-"),
		);
		expect(orphaned.map(({ id }) => id)).toEqual(
			expect.arrayContaining(["node-print-icon", "description:print", "node:print:stroke-0"]),
		);
		const oldLabel = elements.find(({ id }) => id === "label:prepare");
		if (!oldLabel) throw new Error("Expected the original step label");
		const looseLabel = {
			...oldLabel,
			containerId: null,
			originalText: "A free note",
			text: "A free note",
		};
		const extra: ExcalidrawElement[] = [
			{ id: "free-shape", type: "rectangle" },
			{ id: "loose-text", type: "text", text: "A note in the margin" },
			{ id: "free-arrow", type: "arrow", startBinding: null, endBinding: null },
			{ id: "pasted-step", type: "rectangle" },
			{ id: "pasted-label", type: "text", text: "Pasted", containerId: "pasted-step" },
		];
		const edited = [
			...elements
				.filter(({ id }) => id !== oldLabel.id)
				.map((element) => {
					if (deleted.has(element.id)) return { ...element, isDeleted: true };
					if (element.id === "node:prepare") return { ...element, ...inReview, type: "ellipse" };
					if (element.id === "edge:prepare->notify")
						return {
							...element,
							startBinding: { elementId: "node:request" },
							endBinding: { elementId: "node:check" },
						};
					if (element.id === "edge:check->file")
						return { ...element, endBinding: { elementId: "editor-42" } };
					if (element.id === "edge:file->notify")
						return { ...element, startBinding: { elementId: "node:prepare" } };
					if (element.id === "description:request")
						return { ...element, originalText: "By email", text: "By email" };
					if (element.id === "edge:request->notify:label")
						return { ...element, originalText: "READY", text: "READY" };
					return element;
				}),
			looseLabel,
			{
				id: "replacement-label",
				type: "text",
				containerId: "node:prepare",
				originalText: "Assemble the case file",
				text: "Assemble the\ncase file",
			},
			{ id: "editor-42", type: "rectangle", ...inReview, width: 100, height: 50 },
			{ id: "editor-43", type: "text", originalText: "Archive the case", containerId: "editor-42" },
			{
				id: "editor-44",
				type: "arrow",
				startBinding: { elementId: "node:notify" },
				endBinding: { elementId: "editor-42" },
			},
			...extra,
		];
		const { edits, unrecognizedElements } = flowchartEditsFromExcalidraw(document, edited);
		expect(unrecognizedElements).toEqual([...orphaned, looseLabel, ...extra]);
		const result = await runtime.editFlowchart({ artifactId: build.artifact.artifactId, edits });
		if (!result.ok) throw new Error(JSON.stringify(result.issues));
		const after = await read(result.artifact.artifactId);
		expect(after.document.nodes).toEqual({
			request: {
				label: "Receive a completed application from the customer",
				lane: "intake",
				note: "By email",
			},
			prepare: { label: "Assemble the case file", lane: "review", position: inReview },
			check: document.nodes["check"],
			notify: { label: "Notify the customer", lane: "review" },
			"step-editor-42": { label: "Archive the case", lane: "review" },
		});
		expect(new Set(after.document.edges)).toEqual(
			new Set([
				["request", "prepare", "Ready"],
				["request", "notify", "READY"],
				["request", "check"],
				["check", "step-editor-42"],
				["prepare", "notify"],
				["notify", "step-editor-42"],
			]),
		);
		expect(flowchartEditsFromExcalidraw(after.document, after.elements)).toEqual({
			edits: [],
			unrecognizedElements: [],
		});
	});

	describe("arrows that end on a group", () => {
		const network = {
			title: "Network",
			depicts: "components",
			nodes: {
				onprem: "On-premises network",
				gateway: "Transit gateway",
				app: "App servers",
				orders: "Orders database",
				tools: "Admin tools",
			},
			edges: [
				["onprem", "gateway"],
				["gateway", "prod", "Attachment"],
				["prod-subnet", "gateway", "Default route"],
				["app", "orders", "SQL"],
				["gateway", "shared"],
			],
			groups: {
				prod: { label: "Prod VPC", kind: "vpc", contains: ["prod-subnet", "orders"] },
				"prod-subnet": { label: "Private subnet", kind: "subnet", contains: ["app"] },
				shared: { label: "Shared VPC", kind: "vpc", contains: ["tools"] },
			},
		};
		const buildNetwork = async () => {
			const runtime = createTestRuntime();
			const built = await runtime.buildFlowchart({ spec: network });
			if (!built.ok) throw new Error(JSON.stringify(built.issues));
			const { artifactId } = built.artifact;
			return { artifactId, runtime, ...(await readStoredFlowchart(runtime, artifactId)) };
		};

		it("stay on it when an untouched canvas is read back", async () => {
			const { document, elements } = await buildNetwork();
			expect(document.edges).toEqual(network.edges);
			expect(flowchartEditsFromExcalidraw(document, elements)).toEqual({
				edits: [],
				unrecognizedElements: [],
			});
		});

		it("go with a dissolved group, which takes nothing else", async () => {
			const { artifactId, document, runtime } = await buildNetwork();
			const edited = await runtime.editFlowchart({
				artifactId,
				edits: [{ op: "set", groups: { prod: null } }],
			});
			if (!edited.ok) throw new Error(JSON.stringify(edited.issues));
			const after = (await readStoredFlowchart(runtime, edited.artifact.artifactId)).document;
			expect(after.nodes).toEqual(document.nodes);
			expect(after.edges).toEqual(network.edges.filter(([, target]) => target !== "prod"));
			expect(Object.keys(after.groups ?? {})).toEqual(["prod-subnet", "shared"]);
		});
	});

	it("stores nothing when the edited flowchart does not build", async () => {
		const runtime = createTestRuntime();
		const built = await runtime.buildFlowchart({ spec: approvalSpec() });
		if (!built.ok) throw new Error("Expected the base to build.");

		const result = await runtime.editFlowchart({
			artifactId: built.artifact.artifactId,
			edits: [{ op: "disconnect", edges: [["approve", "revise"]] }],
		});

		expect(result).toMatchObject({ ok: false, status: "invalid_flowchart" });
		expect(result.ok ? undefined : result.partial?.artifactId).toBeUndefined();
	});
});

describe("limits", () => {
	it("caps schema issue amplification for every Code Mode operation", async () => {
		const result = await createTestRuntime().buildFlowchart({
			spec: {
				title: "Malformed",
				nodes: Object.fromEntries(Array.from({ length: 1_000 }, (_, index) => [`n${index}`, {}])),
				edges: [],
			},
		});
		expect(result).toMatchObject({ ok: false, status: "invalid_input" });
		expect(result.issues).toHaveLength(21);
		expect(result.issues.at(-1)?.message).toContain("additional input issues were omitted");
	});

	it("fails semantic limits before rendering or persisting artifacts", async () => {
		let renderCalls = 0;
		let writeCalls = 0;
		const store: ArtifactStorageShape = {
			read: () => Effect.succeed(null),
			readManifest: () => Effect.succeed(null),
			write: () => {
				writeCalls += 1;
				return Effect.fail(
					new ArtifactStorageError({
						cause: new Error("invalid flowchart must not persist"),
						message: "invalid flowchart must not persist",
						operation: "write",
					}),
				);
			},
		};
		const runtime = makeTestRuntime({
			store,
			pngRenderer: {
				renderPng: () =>
					Effect.sync(() => {
						renderCalls += 1;
						return new Uint8Array([137, 80, 78, 71]);
					}),
			},
		});
		const result = await runtime.buildFlowchart({
			spec: linearFlowchartSpec(FLOWCHART_MAX_NODES + 1),
			options: { artifactFormats: ["png"] },
		});

		expectBuildFailure(result);
		expect(result.status).toBe("limit_exceeded");
		expect(renderCalls).toBe(0);
		expect(writeCalls).toBe(0);
	});
});
