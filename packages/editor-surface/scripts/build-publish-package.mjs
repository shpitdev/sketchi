import { copyFile, cp, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { rolldown } from "rolldown";
import { dts } from "rolldown-plugin-dts";

const workspace = fileURLToPath(new URL("../../../", import.meta.url));
const dist = resolve(workspace, ".memory/npm-packages/editor");
const editor = resolve(workspace, "packages/editor-surface");
const fonts = resolve(workspace, "packages/drawing/fonts");
const packageName = "@shpitdev/sketchi-editor";
const coreName = "@shpitdev/sketchi";
const workspaceManifest = JSON.parse(await readFile(resolve(editor, "package.json"), "utf8"));
const coreManifest = JSON.parse(
	await readFile(resolve(workspace, ".memory/npm-packages/dist/package.json"), "utf8"),
);
const { version: effectVersion } = JSON.parse(
	await readFile(new URL(import.meta.resolve("effect/package.json")), "utf8"),
);
const peers = {
	react: workspaceManifest.peerDependencies.react,
	"react-dom": workspaceManifest.peerDependencies["react-dom"],
	// Effect UI is experimental, so a new minor version may change it.
	effect: `~${effectVersion}`,
	[coreName]: `^${coreManifest.version}`,
};
const paths = {
	"@sketchi/drawing": `${coreName}/drawing`,
	"@sketchi/drawing/excalidraw": `${coreName}/drawing/excalidraw`,
	"@sketchi/drawing/svg": `${coreName}/drawing/svg`,
};
const external = (id) =>
	Object.hasOwn(paths, id) ||
	Object.keys(peers).some((name) => id === name || id.startsWith(`${name}/`));
const onLog = (level, log, handler) =>
	handler(log.code === "UNRESOLVED_IMPORT" ? "error" : level, log);

async function bundle(input, options) {
	const build = await rolldown({ input, external, onLog, ...options });
	try {
		const { output } = await build.write({
			dir: dist,
			entryFileNames: "[name].js",
			chunkFileNames: "[name].js",
			format: "es",
			paths,
		});
		return output;
	} finally {
		await build.close();
	}
}

async function writeThirdPartyNotices(chunks) {
	const sections = new Set(["# Third-party notices"]);
	const emitted = new Set(chunks.map(({ fileName }) => fileName));
	for (const chunk of chunks) {
		if (chunk.type !== "chunk") throw new Error(`Review the license for ${chunk.fileName}`);
		for (const imported of [...chunk.imports, ...chunk.dynamicImports]) {
			if (emitted.has(imported)) continue;
			if (!external(imported) || imported.startsWith("@sketchi/")) {
				throw new Error(`Unexpected published import ${imported}`);
			}
		}
		for (const id of chunk.moduleIds) {
			if (id === "\0rolldown/runtime.js") {
				const license = await readFile(
					new URL("LICENSE", import.meta.resolve("rolldown/package.json")),
					"utf8",
				);
				if (!license.trim()) throw new Error("Empty license for Rolldown.");
				sections.add(`## Rolldown (generated module helpers)\n\n${license.trimEnd()}`);
			} else if (
				!/^(?:src\/.+\.tsx?|dist\/.+\.d\.ts)$/.test(relative(editor, id)) ||
				/\/(?:generated|node_modules)\//.test(id)
			) {
				throw new Error(`Review the license for inlined source ${id}`);
			}
		}
	}
	for (const family of await readdir(fonts)) {
		const license = await readFile(resolve(fonts, family, "LICENSE"), "utf8");
		if (!license.trim()) throw new Error(`Empty license for the ${family} font.`);
		sections.add(`## ${family} (font)\n\n${license.trimEnd()}`);
	}
	await writeFile(resolve(dist, "THIRD-PARTY-NOTICES.md"), `${[...sections].join("\n\n")}\n`);
}

await rm(dist, { force: true, recursive: true });
await mkdir(dist, { recursive: true });
const entries = (folder, extension) =>
	Object.fromEntries(
		["index", "dom"].map((name) => [name, resolve(editor, folder, name + extension)]),
	);
const js = await bundle(entries("src", ".ts"), {
	platform: "browser",
	transform: { jsx: "react-jsx" },
});
const declarations = await bundle(entries("dist", ".d.ts"), {
	plugins: [dts({ dtsOnly: true, tsconfig: false, resolver: "tsc" })],
});
await writeThirdPartyNotices([...js, ...declarations]);

const manifest = {
	name: packageName,
	version: workspaceManifest.version,
	description: "Embed an editable Sketchi canvas in a React app or any web page.",
	keywords: [
		"diagram",
		"diagram-editor",
		"flowchart",
		"excalidraw",
		"canvas",
		"editor",
		"react",
		"react-component",
		"typescript",
	],
	license: "MIT",
	repository: {
		type: "git",
		url: "git+https://github.com/shpitdev/sketchi.git",
		directory: "packages/editor-surface",
	},
	type: "module",
	sideEffects: ["**/*.css"],
	exports: {
		".": { types: "./index.d.ts", default: "./index.js" },
		"./dom": { types: "./dom.d.ts", default: "./dom.js" },
		"./styles.css": { types: "./styles.d.ts", default: "./styles.css" },
	},
	files: [
		...[...js, ...declarations].map(({ fileName }) => fileName),
		"styles.d.ts",
		"styles.css",
		"fonts",
		"THIRD-PARTY-NOTICES.md",
	],
	peerDependencies: peers,
	peerDependenciesMeta: { react: { optional: true }, "react-dom": { optional: true } },
	publishConfig: { access: "public" },
};
await writeFile(resolve(dist, "package.json"), `${JSON.stringify(manifest, null, 2)}\n`);
await writeFile(resolve(dist, "styles.d.ts"), "export {};\n");
await copyFile(resolve(editor, "src/canvas.css"), resolve(dist, "styles.css"));
await cp(fonts, resolve(dist, "fonts"), { recursive: true });
await copyFile(resolve(editor, "README.md"), resolve(dist, "README.md"));
await copyFile(resolve(workspace, "LICENSE"), resolve(dist, "LICENSE"));
process.stdout.write(`${dist}\n`);
