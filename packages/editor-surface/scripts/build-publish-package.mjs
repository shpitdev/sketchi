import { copyFile, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { rolldown } from "rolldown";
import { dts } from "rolldown-plugin-dts";

const workspace = fileURLToPath(new URL("../../../", import.meta.url));
const dist = resolve(workspace, ".memory/npm-packages/editor");
const editor = resolve(workspace, "packages/editor-surface");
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
	"@excalidraw/excalidraw": workspaceManifest.dependencies["@excalidraw/excalidraw"],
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
			entryFileNames: "index.js",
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
	for (const chunk of chunks) {
		if (chunk.type !== "chunk") throw new Error(`Review the license for ${chunk.fileName}`);
		for (const imported of [...chunk.imports, ...chunk.dynamicImports]) {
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
	if (sections.size === 1)
		sections.add("No third-party code or assets are included. Excalidraw is a peer dependency.");
	await writeFile(resolve(dist, "THIRD-PARTY-NOTICES.md"), `${[...sections].join("\n\n")}\n`);
}

await rm(dist, { force: true, recursive: true });
await mkdir(dist, { recursive: true });
const js = await bundle(resolve(editor, "src/index.ts"), {
	platform: "browser",
	transform: { jsx: "react-jsx" },
});
const declarations = await bundle(resolve(editor, "dist/index.d.ts"), {
	plugins: [dts({ dtsOnly: true, tsconfig: false, resolver: "tsc" })],
});
await writeThirdPartyNotices([...js, ...declarations]);

const manifest = {
	name: packageName,
	version: workspaceManifest.version,
	description: "Embed an editable Sketchi canvas in a React app.",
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
		"./styles.css": { types: "./styles.d.ts", default: "./styles.css" },
	},
	files: [
		"index.js",
		"index.d.ts",
		"styles.d.ts",
		"styles.css",
		"fonts/Excalifont/LICENSE",
		"THIRD-PARTY-NOTICES.md",
	],
	peerDependencies: peers,
	publishConfig: { access: "public" },
};
await writeFile(resolve(dist, "package.json"), `${JSON.stringify(manifest, null, 2)}\n`);
await writeFile(resolve(dist, "styles.d.ts"), "export {};\n");
await copyFile(resolve(editor, "src/canvas.css"), resolve(dist, "styles.css"));
await mkdir(resolve(dist, "fonts/Excalifont"), { recursive: true });
await copyFile(
	resolve(editor, "public/fonts/Excalifont/LICENSE"),
	resolve(dist, "fonts/Excalifont/LICENSE"),
);
await copyFile(resolve(editor, "README.md"), resolve(dist, "README.md"));
await copyFile(resolve(workspace, "LICENSE"), resolve(dist, "LICENSE"));
process.stdout.write(`${dist}\n`);
