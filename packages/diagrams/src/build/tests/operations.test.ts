import { type BuildFlowchartResult } from "../../families/flowchart/build";
import { FLOWCHART_MAX_NODES } from "../../families/flowchart/document/diagram-schemas";
import { getArtifact } from "../../artifacts/get-artifact";
import { buildResponse, type BuildRejection } from "../family-build-pipeline";
import { Context, Effect } from "effect";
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
