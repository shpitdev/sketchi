import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

import { afterEach, assert, describe, it } from "@effect/vitest";
import { DIAGRAM_TYPES } from "@sketchi/diagrams/family-registry";
import { ExcalidrawFile, type ExcalidrawElement } from "@sketchi/drawing/excalidraw";
import { Effect, Schema } from "effect";

import {
	decodeSharePayload,
	EXCALIDRAW_GET_ENDPOINT,
	EXCALIDRAW_POST_ENDPOINT,
	encodeSharePayload,
	serializeForShare,
	ShareCryptoLive,
} from "../src/share/protocol";
import { clipboardTool } from "../src/terminal/clipboard";

const binary = resolve(process.cwd(), "apps/cli/dist/sketchi.js");
const testParent = resolve(process.cwd(), ".memory/cli-tests");
const roots: string[] = [];

afterEach(() => {
	for (const root of roots.splice(0)) rmSync(root, { force: true, recursive: true });
});

const NETWORK_DISABLED = `'use strict';
const blocked = () => { throw new Error('NETWORK_DISABLED_BY_SKETCHI_TEST'); };
for (const name of ['node:net','node:tls','node:http','node:https','node:http2','node:dgram']) {
	const value = require(name);
	for (const key of ['connect','createConnection','request','get','createClient','createSocket']) {
		if (typeof value[key] === 'function') value[key] = blocked;
	}
}
const dns = require('node:dns');
for (const key of Object.keys(dns)) {
	if (/^(lookup|resolve)/.test(key) && typeof dns[key] === 'function') dns[key] = blocked;
}
globalThis.fetch = blocked;
`;

const SHARE_KEY = "AAAAAAAAAAAAAAAAAAAAAA";
const Placed = Schema.StructWithRest(Schema.Struct({ x: Schema.Number, y: Schema.Number }), [
	Schema.Record(Schema.String, Schema.Unknown),
]);
const Sized = Schema.Struct({ width: Schema.Number, height: Schema.Number });
const Point = Schema.Tuple([Schema.Number, Schema.Number]);
const Bent = Schema.Struct({ points: Schema.NonEmptyArray(Point) });

function placed(elements: ReadonlyArray<ExcalidrawElement>, id: string) {
	const element = elements.find((candidate) => candidate.id === id);
	assert.isDefined(element);
	return Schema.decodeUnknownSync(Placed)(element);
}

function shift(element: ExcalidrawElement, dx: number, dy: number) {
	const { x, y } = Schema.decodeUnknownSync(Placed)(element);
	return { x: x + dx, y: y + dy };
}

function withElements(
	scene: ExcalidrawFile,
	change: (element: ExcalidrawElement) => ExcalidrawElement,
): ExcalidrawFile {
	return { ...scene, elements: scene.elements.map(change) };
}

/**
 * Stands in for Excalidraw's storage: uploads land in <home>/shares/<id> and downloads read
 * them back. Every other request stays blocked.
 */
function shareStorageStub(shares: string) {
	return `'use strict';
const { existsSync, readFileSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');
const blocked = globalThis.fetch;
let uploads = 0;
globalThis.fetch = async (input, init) => {
	const url = typeof input === 'string' ? input : (input.url ?? input.href);
	if (url === ${JSON.stringify(EXCALIDRAW_POST_ENDPOINT)}) {
		const body = init?.body ?? new Uint8Array(await input.arrayBuffer());
		const id = 'upload' + String(++uploads) + '_' + String(process.pid);
		writeFileSync(join(${JSON.stringify(shares)}, id), Buffer.from(body));
		return new Response(JSON.stringify({ id, data: ${JSON.stringify(EXCALIDRAW_GET_ENDPOINT)} + id }), { status: 200 });
	}
	const id = url.startsWith(${JSON.stringify(EXCALIDRAW_GET_ENDPOINT)}) ? url.slice(${String(EXCALIDRAW_GET_ENDPOINT.length)}) : '';
	const file = join(${JSON.stringify(shares)}, id);
	if (!id || !/^[A-Za-z0-9_-]+$/.test(id) || !existsSync(file)) return blocked(input, init);
	return new Response(readFileSync(file), { status: 200 });
};
`;
}

function offlineCli() {
	mkdirSync(testParent, { recursive: true });
	const home = mkdtempSync(join(testParent, "cli-"));
	roots.push(home);
	const preload = join(home, "network-disabled.cjs");
	writeFileSync(preload, NETWORK_DISABLED, "utf8");
	const shares = join(home, "shares");
	mkdirSync(shares);
	const shareServer = join(home, "share-server.cjs");
	writeFileSync(shareServer, shareStorageStub(shares), "utf8");
	const env: NodeJS.ProcessEnv = {
		...process.env,
		HOME: home,
		NODE_OPTIONS: `--require=${preload} --require=${shareServer}`,
	};
	delete env["FORCE_COLOR"];
	delete env["NO_COLOR"];
	const run = (args: ReadonlyArray<string>, input?: string) => {
		const result = spawnSync(process.execPath, [binary, ...args], {
			cwd: home,
			encoding: "utf8",
			env,
			input,
			timeout: 60_000,
		});
		assert.notInclude(result.stderr, "NETWORK_DISABLED_BY_SKETCHI_TEST");
		return result;
	};
	const json = (exit: number, args: ReadonlyArray<string>, input?: string) => {
		const result = run([...args, "--output", "json"], input);
		assert.strictEqual(result.status, exit, `${args.join(" ")}: ${result.stderr}`);
		return JSON.parse(exit === 0 ? result.stdout : result.stderr);
	};
	/** Runs sketchi share and returns the scene a browser would open from the link. */
	const shareScene = async (diagramId: string): Promise<ExcalidrawFile> => {
		const link: string = json(0, ["share", diagramId]).data.link;
		const [id = "", key = ""] = link.slice(link.indexOf("#json=") + 6).split(",");
		const scene = await Effect.runPromise(
			decodeSharePayload(readFileSync(join(shares, id)), key).pipe(Effect.provide(ShareCryptoLive)),
		);
		return Schema.decodeUnknownSync(ExcalidrawFile)({ files: {}, ...Object(scene) });
	};
	/** Encrypts an edited scene as an Excalidraw share the CLI can pull, and returns its link. */
	const publish = async (id: string, scene: unknown) => {
		const body = await Effect.runPromise(
			serializeForShare(scene).pipe(
				Effect.flatMap((bytes) => encodeSharePayload(bytes, SHARE_KEY)),
				Effect.provide(ShareCryptoLive),
			),
		);
		writeFileSync(join(shares, id), body);
		return `https://excalidraw.com/#json=${id},${SHARE_KEY}`;
	};
	return { home, run, json, shareScene, publish };
}

const flowchart = {
	type: "flowchart",
	spec: {
		id: "release-flow",
		title: "Release approval",
		nodes: {
			start: "Change proposed",
			review: "Review evidence",
			decision: "Evidence complete?",
			approve: "Approve release",
			revise: "Request revision",
			end: "Release decision recorded",
		},
		edges: [
			["start", "review"],
			["review", "decision"],
			["decision", "approve", "Complete"],
			["decision", "revise", "Incomplete"],
			["approve", "end"],
			["revise", "end"],
		],
	},
};
const mindmap = {
	type: "mindmap",
	spec: {
		id: "launch-map",
		title: "Launch plan",
		root: {
			label: "Launch",
			children: [
				{ label: "Product", children: [{ label: "Readiness review" }] },
				{ label: "Operations", children: [{ label: "Runbook" }] },
			],
		},
	},
};
const mindmapPatch = {
	intent: "Color the product branch.",
	operations: [
		{
			op: "setStyle",
			selector: { labels: ["Product"] },
			style: { fillColor: "#dbeafe", strokeColor: "#2563eb" },
		},
	],
};
const retitled = <T extends { spec: object }>(document: T, title: string): T => ({
	...document,
	spec: { ...document.spec, title },
});

describe("sketchi offline command flow", () => {
	it("creates, edits, restores, patches, lists and exports without touching the network", () => {
		const { home, json, run } = offlineCli();

		assert.strictEqual(
			json(0, ["create", "--json", JSON.stringify(flowchart)]).data.id,
			"release-flow",
		);
		const edited = json(0, [
			"edit",
			"release-flow",
			"--json",
			JSON.stringify(retitled(flowchart, "Release approval revised")),
		]);
		assert.strictEqual(edited.data.revision, 2);
		const restored = json(0, ["restore", "release-flow", "--revision", "1"]);
		assert.include(restored.data, { restoredFromRevision: 1, revision: 3, authority: "canonical" });
		assert.strictEqual(
			json(0, ["show", "release-flow"]).data.document.spec.title,
			"Release approval",
		);
		assert.strictEqual(
			json(3, ["patch", "release-flow", "--json", JSON.stringify(mindmapPatch)]).error.code,
			"invalid_document",
		);

		const titlePrefix = `${"界".repeat(22)}a`;
		const conjunctTitle = `${titlePrefix}ष्ट्र Extra`;
		json(0, ["create", "--file", "-"], `${JSON.stringify(retitled(mindmap, conjunctTitle))}\n`);
		const list = run(["list"]);
		assert.strictEqual(list.status, 0, list.stderr);
		const truncated = list.stdout.split("\n").find((line) => line.startsWith("launch-map"));
		assert.include(truncated ?? "", `${titlePrefix}…`);
		json(0, [
			"edit",
			"launch-map",
			"--json",
			JSON.stringify(retitled(mindmap, "Launch plan revised")),
		]);
		const patched = json(0, ["patch", "launch-map", "--file", "-"], JSON.stringify(mindmapPatch));
		assert.include(patched.data, { revision: 3, authority: "patched" });
		assert.strictEqual(
			json(6, ["edit", "launch-map", "--json", JSON.stringify(mindmap)]).error.code,
			"detached_edit",
		);
		assert.strictEqual(
			json(0, ["restore", "launch-map", "--revision", "2"]).data.authority,
			"canonical",
		);

		assert.sameMembers(
			json(0, ["list"]).data.map(({ id }: { id: string }) => id),
			["release-flow", "launch-map"],
		);
		const destination = join(home, "release-flow.png");
		const png = run(["export", "release-flow", "--format", "png", "--dest", destination]);
		assert.strictEqual(png.status, 0, png.stderr);
		assert.deepStrictEqual(
			[...readFileSync(destination).subarray(0, 8)],
			[137, 80, 78, 71, 13, 10, 26, 10],
		);
		const excalidraw = run(["export", "launch-map", "--format", "excalidraw", "--dest", "-"]);
		assert.strictEqual(excalidraw.status, 0, excalidraw.stderr);
		const file = Schema.decodeUnknownSync(ExcalidrawFile)(JSON.parse(excalidraw.stdout));
		assert.isAbove(file.elements.length, 0);

		assert.strictEqual(json(3, ["create", "--json", "{}"]).error.code, "invalid_document");
		assert.strictEqual(json(5, ["show", "missing-diagram"]).error.code, "diagram_not_found");
		assert.strictEqual(
			json(6, ["create", "--json", JSON.stringify(flowchart)]).error.code,
			"diagram_already_exists",
		);
	});

	it("prints for every diagram type an example that create accepts", () => {
		const { json } = offlineCli();
		for (const type of DIAGRAM_TYPES) {
			const { example } = json(0, ["docs", type]).data;
			assert.strictEqual(
				json(0, ["create", "--json", JSON.stringify(example)]).data.id,
				example.spec.id,
			);
		}
	});

	it("keeps a pulled flowchart canonical when the canvas changes map to edits", async () => {
		const { home, json, shareScene, publish } = offlineCli();
		json(0, ["create", "--json", JSON.stringify(flowchart)]);
		const shared = await shareScene("release-flow");
		const unchanged = json(0, ["pull", "release-flow", "--link", await publish("same", shared)]);
		assert.include(unchanged.data, { revision: 1, authority: "canonical" });

		const before = placed(shared.elements, "node:approve");
		const moved = { x: before.x + 240, y: before.y + 40 };
		const dragged = withElements(shared, (element) =>
			element.id === "node:approve" || element["containerId"] === "node:approve"
				? { ...element, ...shift(element, 240, 40) }
				: element,
		);
		const pulled = json(0, ["pull", "release-flow", "--link", await publish("dragged", dragged)]);
		assert.include(pulled.data, {
			revision: 2,
			authority: "canonical",
			documentAuthoritative: true,
		});
		assert.deepStrictEqual(
			json(0, ["show", "release-flow"]).data.document.spec.nodes.approve.position,
			moved,
		);

		const branching = await shareScene("release-flow");
		const label = placed(branching.elements, "edge:decision->approve:label");
		assert.strictEqual(label["containerId"], "edge:decision->approve");
		const branchDragged = withElements(branching, (element) =>
			element.id === "node:decision" || element["containerId"] === "node:decision"
				? { ...element, ...shift(element, -40, 0) }
				: element.id === "edge:decision->approve"
					? { ...element, ...shift(element, -40, 0) }
					: element.id === label["id"]
						? { ...element, width: Number(label["width"]) - 4 }
						: element,
		);
		const link = await publish("branch-dragged", branchDragged);
		assert.include(json(0, ["pull", "release-flow", "--link", link]).data, {
			revision: 3,
			authority: "canonical",
		});

		const relabel = { edits: [{ op: "set", nodes: { start: { label: "Change drafted" } } }] };
		const edited = json(0, ["edit", "release-flow", "--json", JSON.stringify(relabel)]);
		assert.include(edited.data, { revision: 4, authority: "canonical" });
		const canvasPath = join(home, ".sketchi/diagrams/release-flow/diagram.excalidraw");
		const relabeled = Schema.decodeUnknownSync(ExcalidrawFile)(
			JSON.parse(readFileSync(canvasPath, "utf8")),
		).elements;
		assert.include(
			relabeled.find((element) => element.id === "label:start")?.["originalText"],
			"Change drafted",
		);
		const kept = placed(relabeled, "node:approve");
		assert.deepStrictEqual({ x: kept.x, y: kept.y }, moved);

		const current = await shareScene("release-flow");
		const freeShape = {
			...placed(current.elements, "node:start"),
			id: "free-shape",
			x: kept.x + 600,
			boundElements: [],
			groupIds: [],
		};
		const annotated = { ...current, elements: [...current.elements, freeShape] };
		const detached = json(0, ["pull", "release-flow", "--link", await publish("free", annotated)]);
		assert.include(detached.data, { revision: 5, authority: "detached" });
	});

	it("keeps links shared before labels were bound to arrows canonical", async () => {
		const { home, json, shareScene, publish } = offlineCli();
		json(0, ["create", "--json", JSON.stringify(flowchart)]);
		const canvasPath = join(home, ".sketchi/diagrams/release-flow/diagram.excalidraw");
		const stored = Schema.decodeUnknownSync(ExcalidrawFile)(
			JSON.parse(readFileSync(canvasPath, "utf8")),
		);
		const label = placed(stored.elements, "edge:decision->approve:label");
		assert.isNull(label["containerId"]);
		const shared = await shareScene("release-flow");
		const sourceStamp = placed(shared.elements, "node:decision")["customData"];
		const loose = withElements(stored, (element) => ({ ...element, customData: sourceStamp }));

		const unchanged = json(0, ["pull", "release-flow", "--link", await publish("loose", loose)]);
		assert.include(unchanged.data, { revision: 1, authority: "canonical" });

		const recolored = withElements(loose, (element) =>
			element.id === label["id"] ? { ...element, strokeColor: "#ff0000" } : element,
		);
		const link = await publish("loose-recolored", recolored);
		assert.include(json(0, ["pull", "release-flow", "--link", link]).data, {
			revision: 2,
			authority: "detached",
		});
	});

	it("detaches a pulled flowchart when the canvas has changes edits cannot carry", async () => {
		const { json, shareScene, publish } = offlineCli();
		const changeOne =
			(id: string, change: (element: ExcalidrawElement) => object) => (scene: ExcalidrawFile) =>
				withElements(scene, (element) =>
					element.id === id ? { ...element, ...change(element) } : element,
				);
		const changes: Record<string, (scene: ExcalidrawFile) => ExcalidrawFile> = {
			color: changeOne("node:approve", () => ({
				strokeColor: "#ff0000",
				backgroundColor: "#00ff00",
			})),
			"font size": changeOne("label:approve", () => ({ fontSize: 40 })),
			resize: changeOne("node:approve", (element) => {
				const { width, height } = Schema.decodeUnknownSync(Sized)(element);
				return { width: width + 100, height: height + 60 };
			}),
			rotation: changeOne("node:approve", () => ({ angle: 0.5 })),
			"bent arrow": changeOne("edge:start->review", (element) => {
				const { points } = Schema.decodeUnknownSync(Bent)(element);
				const [first, ...rest] = points;
				const last = rest.at(-1) ?? first;
				return { points: [first, [last[0] / 2 + 30, last[1] / 2 - 40], last] };
			}),
			"moved arrow label": changeOne("edge:decision->approve:label", () => ({
				labelPosition: 0.9,
			})),
			"unbound arrow label": (scene) =>
				withElements(scene, (element) =>
					element.id === "edge:decision->approve:label"
						? { ...element, containerId: null }
						: element.id === "edge:decision->approve"
							? { ...element, boundElements: null }
							: element,
				),
			alignment: changeOne("label:approve", () => ({ textAlign: "left", verticalAlign: "top" })),
			"arrow binding": changeOne("edge:start->review", (element) => ({
				endBinding: { ...Object(element["endBinding"]), focus: 0.7, gap: 30 },
			})),
			"z-order": (scene) => ({ ...scene, elements: [...scene.elements].reverse() }),
		};
		for (const [name, change] of Object.entries(changes)) {
			const id = `release-flow-${name.replaceAll(" ", "-")}`;
			json(0, [
				"create",
				"--json",
				JSON.stringify({ ...flowchart, spec: { ...flowchart.spec, id } }),
			]);
			const link = await publish(id, change(await shareScene(id)));
			assert.include(
				json(0, ["pull", id, "--link", link]).data,
				{ revision: 2, authority: "detached" },
				name,
			);
		}
	});

	it("detaches a pulled flowchart canvas shared from an older revision", async () => {
		const { json, shareScene, publish } = offlineCli();
		json(0, ["create", "--json", JSON.stringify(flowchart)]);
		const stale = await shareScene("release-flow");
		const edits = [
			{
				op: "set",
				nodes: { review: { label: "Review all evidence" }, extra: { label: "Extra step" } },
			},
			{
				op: "connect",
				edges: [
					["review", "extra"],
					["extra", "decision"],
				],
			},
		];
		json(0, ["edit", "release-flow", "--json", JSON.stringify({ edits })]);
		const pulled = json(0, ["pull", "release-flow", "--link", await publish("stale", stale)]);
		assert.include(pulled.data, { revision: 3, authority: "detached" });
		const { nodes } = json(0, ["show", "release-flow"]).data.document.spec;
		assert.include(JSON.stringify(nodes.extra), "Extra step");
		assert.include(JSON.stringify(nodes.review), "Review all evidence");
	});

	it("keeps share-link keys out of parser and typed error output", () => {
		const { run } = offlineCli();
		const bearer = "https://excalidraw.com/#json=AAAAAAAAAAAAAAAAAAAAAA,BBBBBBBBBBBBBBBBBBBBBB";
		for (const args of [
			["pull", "missing", "--link", bearer, "--output", bearer],
			["pull", bearer, "--link", bearer, "--output", "json"],
		]) {
			const result = run(args);
			assert.include([2, 3], result.status);
			assert.notInclude(result.stdout, bearer);
			assert.notInclude(result.stderr, bearer);
			assert.include(result.stderr, "[redacted-share-link]");
		}
	});
});

describe("clipboard tools", () => {
	it("pass the PNG path as data, never inside a script", () => {
		const path = '/tmp/a "b"; rm -rf x.png';
		const mac = clipboardTool("darwin", {});
		assert.strictEqual(mac?._tag, "File");
		if (mac?._tag === "File") {
			const args = mac.args(path);
			assert.strictEqual(args.at(-1), path);
			assert.isFalse(args.slice(0, -1).some((arg) => arg.includes("/tmp/a")));
		}
		const windows = clipboardTool("win32", {});
		assert.strictEqual(windows?._tag, "File");
		if (windows?._tag === "File") {
			assert.isFalse(windows.args(path).some((arg) => arg.includes("/tmp/a")));
			assert.deepStrictEqual(windows.env(path), { SKETCHI_CLIPBOARD_FILE: path });
		}
	});
});
