import { copyFile, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { rolldown } from "rolldown";
import { dts } from "rolldown-plugin-dts";

const workspace = fileURLToPath(new URL("../../../", import.meta.url));
const dist = resolve(workspace, ".memory/npm-packages/dist");
const fromWorkspace = (specifier) => fileURLToPath(import.meta.resolve(specifier));
const { version } = JSON.parse(
	await readFile(resolve(workspace, "packages/diagrams/package.json"), "utf8"),
);
const entries = {
	flowchart: fromWorkspace("@sketchi/diagrams/flowchart"),
	client: fromWorkspace("@sketchi/diagrams/client"),
	"code-mode": fromWorkspace("@sketchi/diagrams/code-mode"),
	drawing: fromWorkspace("@sketchi/drawing"),
	"drawing/excalidraw": fromWorkspace("@sketchi/drawing/excalidraw"),
	"drawing/svg": fromWorkspace("@sketchi/drawing/svg"),
};
const namespaces = {
	Flowchart: "flowchart",
	Client: "client",
	CodeMode: "code-mode",
	Drawing: "drawing",
	Excalidraw: "drawing/excalidraw",
	Svg: "drawing/svg",
};
const external = /^effect(?:\/|$)/;

function checkContents(output) {
	const chunks = output.filter((asset) => asset.type === "chunk");
	const byName = new Map(chunks.map((chunk) => [chunk.fileName, chunk]));
	for (const chunk of chunks) {
		const leak = chunk.moduleIds.find((id) =>
			/node-logo-svgs|headless-dom|\/(?:generate|diagram-generation|cloudflare)\/|\/@effect\/ai-/.test(
				id,
			),
		);
		if (leak) throw new Error(`Unexpected published module ${leak}`);
		for (const imported of [...chunk.imports, ...chunk.dynamicImports]) {
			if (!byName.has(imported) && !external.test(imported))
				throw new Error(`Unexpected external import ${imported}`);
		}
	}
	for (const entry of ["flowchart", "code-mode", "drawing", "drawing/excalidraw", "drawing/svg"]) {
		const seen = new Set();
		function checkFlowchart(fileName) {
			const chunk = byName.get(fileName);
			if (!chunk || seen.has(fileName)) return;
			seen.add(fileName);
			const leak = chunk.moduleIds.find(
				(id) =>
					/\/families\/(?!(?:flowchart|orthogonal-routes)\/)[^/]+\/|\/family-registry\.js$/.test(
						id,
					) ||
					(entry === "flowchart" && /\/diagrams\/dist\/(?:client|code-mode)(?:\.js$|\/)/.test(id)),
			);
			if (leak) throw new Error(`The published ${entry} entry pulls in ${leak}`);
			for (const child of [...chunk.imports, ...chunk.dynamicImports]) checkFlowchart(child);
		}
		checkFlowchart(`${entry}.js`);
	}
}

const catalogRequire = createRequire(fromWorkspace("@sketchi/icon-catalog"));
const thirdPartySources = new Map([
	[
		"packages/icons/catalog/dist/generated/common-words.json",
		{
			name: "SCOWL (via wordlist-english; used to select common words for icon search)",
			license: () =>
				resolve(dirname(catalogRequire.resolve("wordlist-english/package.json")), "Copyright"),
		},
	],
	[
		"\0rolldown/runtime.js",
		{
			name: "Rolldown (generated module helpers)",
			license: () => new URL("LICENSE", import.meta.resolve("rolldown/package.json")),
		},
	],
]);

const portedDrawingRules = {
	name: "Excalidraw and its drawing libraries",
	license: () => resolve(workspace, "packages/drawing/src/svg/LICENSE-THIRD-PARTY"),
};

async function writeThirdPartyNotices(output) {
	const notices = new Map();
	for (const chunk of output) {
		if (chunk.type !== "chunk") throw new Error(`Review the license for ${chunk.fileName}`);
		for (const id of chunk.moduleIds) {
			const source = id.startsWith("\0") ? id : relative(workspace, id);
			const notice = thirdPartySources.get(source);
			if (notice) {
				notices.set(notice.name, notice);
				continue;
			}
			if (source.startsWith("packages/drawing/dist/svg/"))
				notices.set(portedDrawingRules.name, portedDrawingRules);
			// Only first-party code is covered by the root LICENSE; data must be reviewed explicitly.
			if (
				!/^packages\/(?:diagrams|drawing|icons\/catalog|observability)\/dist\/.+\.(?:js|d\.ts)$/.test(
					source,
				) ||
				/\/(?:generated|node_modules)\//.test(source)
			) {
				throw new Error(`Review the license for inlined source ${source}`);
			}
		}
	}
	const sections = ["# Third-party notices"];
	for (const [name, notice] of notices) {
		const license = await readFile(notice.license(), "utf8");
		if (!license.trim()) throw new Error(`Empty license for ${name}`);
		sections.push(`## ${name}\n\n${license.trimEnd()}`);
	}
	await writeFile(resolve(dist, "THIRD-PARTY-NOTICES.md"), `${sections.join("\n\n")}\n`);
}

const toDeclaration = (file) => file.replace(/\.js$/, ".d.ts");
// Use the same declaration files as the workspace build instead of inferring types again.
const declarationPaths = Object.fromEntries(
	[
		"@sketchi/drawing",
		"@sketchi/drawing/artifacts",
		"@sketchi/drawing/excalidraw",
		"@sketchi/drawing/svg",
		"@sketchi/icon-catalog",
		"@sketchi/observability",
	].map((specifier) => [specifier, [toDeclaration(fromWorkspace(specifier))]]),
);
const onLog = (level, log, handler) =>
	handler(log.code === "UNRESOLVED_IMPORT" ? "error" : level, log);

await rm(dist, { force: true, recursive: true });
await mkdir(dist, { recursive: true });

const bundled = [];
const js = await rolldown({
	input: entries,
	external,
	platform: "browser",
	treeshake: { moduleSideEffects: "no-external" },
	onLog,
});
try {
	const { output } = await js.write({
		dir: dist,
		format: "es",
		entryFileNames: "[name].js",
		chunkFileNames: "chunks/[name]-[hash].js",
	});
	checkContents(output);
	bundled.push(...output);
} finally {
	await js.close();
}

const declarations = await rolldown({
	input: Object.fromEntries(
		Object.entries(entries).map(([entry, file]) => [entry, toDeclaration(file)]),
	),
	external,
	plugins: [
		dts({
			dtsOnly: true,
			tsconfig: false,
			resolver: "tsc",
			compilerOptions: { paths: declarationPaths },
		}),
	],
	onLog,
});
try {
	const { output } = await declarations.write({
		dir: dist,
		format: "es",
		entryFileNames: "[name].js",
		chunkFileNames: "chunks/[name]-[hash].js",
	});
	bundled.push(...output);
} finally {
	await declarations.close();
}
await writeThirdPartyNotices(bundled);

const rootEntry = Object.entries(namespaces)
	.map(([namespace, entry]) => `export * as ${namespace} from "./${entry}.js";\n`)
	.join("");
await writeFile(resolve(dist, "index.js"), rootEntry);
await writeFile(resolve(dist, "index.d.ts"), rootEntry);

const manifest = {
	name: "@shpitdev/sketchi",
	version,
	description: "Build and edit Sketchi diagrams in your own process, without model providers.",
	keywords: [
		"diagram",
		"diagrams",
		"flowchart",
		"excalidraw",
		"mindmap",
		"sequence-diagram",
		"code-mode",
		"effect",
		"typescript",
	],
	license: "MIT",
	repository: {
		type: "git",
		url: "git+https://github.com/shpitdev/sketchi.git",
		directory: "packages/diagrams",
	},
	type: "module",
	sideEffects: false,
	exports: {
		".": { types: "./index.d.ts", default: "./index.js" },
		...Object.fromEntries(
			Object.keys(entries).map((entry) => [
				`./${entry}`,
				{ types: `./${entry}.d.ts`, default: `./${entry}.js` },
			]),
		),
	},
	files: ["*.js", "*.d.ts", "chunks", "drawing", "THIRD-PARTY-NOTICES.md"],
	peerDependencies: { effect: "^4.0" },
	publishConfig: { access: "public" },
};
await writeFile(resolve(dist, "package.json"), `${JSON.stringify(manifest, null, 2)}\n`);
await copyFile(resolve(workspace, "packages/diagrams/README.md"), resolve(dist, "README.md"));
await copyFile(resolve(workspace, "LICENSE"), resolve(dist, "LICENSE"));
process.stdout.write(`${dist}\n`);
