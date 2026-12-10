import { readFileSync } from "node:fs";
import { copyFile, mkdir, rm, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { rolldown } from "rolldown";
import { dts } from "rolldown-plugin-dts";

const workspace = fileURLToPath(new URL("../../../", import.meta.url));
const dist = resolve(workspace, ".memory/npm-packages/dist");
const fromWorkspace = (specifier) => fileURLToPath(import.meta.resolve(specifier));
const dependenciesOf = (folder) =>
	JSON.parse(readFileSync(resolve(workspace, `packages/${folder}/package.json`), "utf8"))
		.dependencies;
const entries = {
	flowchart: fromWorkspace("@sketchi/diagrams/flowchart"),
	client: fromWorkspace("@sketchi/diagrams/client"),
	"code-mode": fromWorkspace("@sketchi/diagrams/code-mode"),
	drawing: fromWorkspace("@sketchi/drawing"),
	"drawing/excalidraw": fromWorkspace("@sketchi/drawing/excalidraw"),
};
const drawing = dependenciesOf("drawing");
const dependencies = {
	"fractional-indexing": drawing["fractional-indexing"],
	"fast-xml-parser": dependenciesOf("icons/catalog")["fast-xml-parser"],
};
const external = [/^effect(?:\/|$)/, ...Object.keys(dependencies)];
const isExternal = (id) =>
	external.some((rule) => (typeof rule === "string" ? rule === id : rule.test(id)));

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
			if (!byName.has(imported) && !isExternal(imported))
				throw new Error(`Unexpected external import ${imported}`);
		}
	}
	const seen = new Set();
	function checkFlowchart(fileName) {
		const chunk = byName.get(fileName);
		if (!chunk || seen.has(fileName)) return;
		seen.add(fileName);
		const leak = chunk.moduleIds.find((id) =>
			/\/families\/(?!(?:flowchart|orthogonal-routes)\/)[^/]+\/|\/family-registry\.js/.test(id),
		);
		if (leak) throw new Error(`The published flowchart host pulls in ${leak}`);
		for (const child of [...chunk.imports, ...chunk.dynamicImports]) checkFlowchart(child);
	}
	for (const entry of ["flowchart", "code-mode", "drawing", "drawing/excalidraw"])
		checkFlowchart(`${entry}.js`);
}

const toDeclaration = (file) => file.replace(/\.js$/, ".d.ts");
// Use the same declaration files as the workspace build instead of inferring types again.
const declarationPaths = Object.fromEntries(
	[
		"@sketchi/drawing",
		"@sketchi/drawing/artifacts",
		"@sketchi/drawing/excalidraw",
		"@sketchi/icon-catalog",
		"@sketchi/observability",
	].map((specifier) => [specifier, [toDeclaration(fromWorkspace(specifier))]]),
);
const onLog = (level, log, handler) =>
	handler(log.code === "UNRESOLVED_IMPORT" ? "error" : level, log);

await rm(dist, { force: true, recursive: true });
await mkdir(dist, { recursive: true });

const js = await rolldown({ input: entries, external, platform: "browser", onLog });
try {
	const { output } = await js.write({
		dir: dist,
		format: "es",
		entryFileNames: "[name].js",
		chunkFileNames: "chunks/[name]-[hash].js",
	});
	checkContents(output);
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
	await declarations.write({
		dir: dist,
		format: "es",
		entryFileNames: "[name].js",
		chunkFileNames: "chunks/[name]-[hash].js",
	});
} finally {
	await declarations.close();
}

const manifest = {
	name: "@shpitdev/sketchi",
	version: "0.1.0",
	description: "Build and edit Sketchi diagrams in your own process, without model providers.",
	license: "MIT",
	repository: {
		type: "git",
		url: "git+https://github.com/shpitdev/sketchi.git",
		directory: "packages/diagrams",
	},
	type: "module",
	sideEffects: false,
	exports: Object.fromEntries(
		Object.keys(entries).map((entry) => [
			`./${entry}`,
			{ types: `./${entry}.d.ts`, default: `./${entry}.js` },
		]),
	),
	files: ["*.js", "*.d.ts", "chunks", "drawing"],
	dependencies,
	peerDependencies: { effect: "^4.0", linkedom: drawing.linkedom },
	peerDependenciesMeta: { linkedom: { optional: true } },
	publishConfig: { access: "public" },
};
await writeFile(resolve(dist, "package.json"), `${JSON.stringify(manifest, null, 2)}\n`);
await copyFile(resolve(workspace, "packages/diagrams/README.md"), resolve(dist, "README.md"));
await copyFile(resolve(workspace, "LICENSE"), resolve(dist, "LICENSE"));
process.stdout.write(`${dist}\n`);
