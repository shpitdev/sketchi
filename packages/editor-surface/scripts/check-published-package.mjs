import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { copyFile, cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { checkConsumerDeclarations } from "../../../tools/npm-packages/check-consumer-declarations.mjs";

const distribution = fileURLToPath(new URL("../../../.memory/npm-packages/", import.meta.url));
const editor = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
const workspace = JSON.parse(
	await readFile(new URL("../../../package.json", import.meta.url), "utf8"),
);
const effect = JSON.parse(
	await readFile(new URL(import.meta.resolve("effect/package.json")), "utf8"),
);
const tsc = fileURLToPath(import.meta.resolve("typescript/bin/tsc6"));
// Excalidraw 0.18.1 references unpublished declarations, including @excalidraw/math.
const skipLibCheck = true;
const cwd = await mkdtemp(resolve(tmpdir(), "sketchi-editor-published-"));

function run(command, args, stdout = "pipe") {
	return execFileSync(command, args, {
		cwd,
		encoding: "utf8",
		stdio: ["ignore", stdout, "inherit"],
	});
}

function pack(folder) {
	const [tarball] = JSON.parse(run("npm", ["pack", resolve(distribution, folder), "--json"]));
	if (!tarball.files.some(({ path }) => path === "THIRD-PARTY-NOTICES.md")) {
		throw new Error(`${tarball.name} is missing its third-party notices.`);
	}
	process.stdout.write(
		`${tarball.name}@${tarball.version}: ${tarball.size} bytes packed, ${tarball.entryCount} files\n`,
	);
	return tarball;
}

const installedDependencies = (entry) => ({ ...entry.dependencies, ...entry.optionalDependencies });
/** The first version a caret range allows, so the package is checked on the oldest React it claims. */
const oldest = (range) => range.replace(/^\^/, "");
const readManifest = async (pkg) =>
	JSON.parse(await readFile(resolve(pkg.path, "package.json"), "utf8"));

function checkForWorkspaceDependencies(entry) {
	for (const [name, dependency] of Object.entries(installedDependencies(entry))) {
		if (name.startsWith("@sketchi/")) throw new Error(`The consumer installed ${name}.`);
		checkForWorkspaceDependencies(dependency);
	}
}

async function checkUsedDependencies(consumer, tarballs) {
	const installed = installedDependencies(consumer);
	const usedByHost = new Set(tarballs.map(({ name }) => name));
	for (const pack of tarballs) {
		const pkg = installed[pack.name];
		const manifest = await readManifest(pkg);
		const used = new Set();
		for (const { path } of pack.files) {
			if (!path.endsWith(".js")) continue;
			const shipped = await readFile(resolve(pkg.path, path), "utf8");
			const source = ts.createSourceFile(path, shipped, ts.ScriptTarget.Latest);
			function record(specifier) {
				if (!specifier || !ts.isStringLiteralLike(specifier)) return;
				const name = /^(?:@[^/]+\/)?[\w-][\w.-]*/.exec(specifier.text)?.[0];
				if (name) used.add(name);
			}
			function visit(node) {
				if (ts.isImportDeclaration(node) && node.importClause) record(node.moduleSpecifier);
				if (ts.isExportDeclaration(node)) record(node.moduleSpecifier);
				if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword)
					record(node.arguments[0]);
				ts.forEachChild(node, visit);
			}
			visit(source);
		}
		// Shared host peers can be required by another peer (Excalidraw requires React DOM).
		for (const name of Object.keys(manifest.peerDependencies ?? {})) {
			if (!used.has(name)) continue;
			const peer = await readManifest(installed[name]);
			for (const required of Object.keys(peer.peerDependencies ?? {})) {
				if (!peer.peerDependenciesMeta?.[required]?.optional) used.add(required);
			}
		}
		for (const name of new Set([
			...Object.keys(installedDependencies(pkg)),
			...Object.keys(manifest.dependencies ?? {}),
			...Object.keys(manifest.optionalDependencies ?? {}),
			...Object.keys(manifest.peerDependencies ?? {}),
		])) {
			if (!used.has(name)) throw new Error(`${pack.name} does not use ${name}.`);
		}
		for (const name of used) usedByHost.add(name);
	}
	for (const name of Object.keys(installed)) {
		if (!usedByHost.has(name)) throw new Error(`The consumer unexpectedly installed ${name}.`);
	}
}

try {
	const tarballs = [pack("dist"), pack("editor")];
	const dependencies = {
		...Object.fromEntries(tarballs.map(({ name, filename }) => [name, `file:./${filename}`])),
		effect: effect.version,
		react: oldest(editor.peerDependencies.react),
		"react-dom": oldest(editor.peerDependencies["react-dom"]),
		"@excalidraw/excalidraw": editor.dependencies["@excalidraw/excalidraw"],
	};
	const devDependencies = Object.fromEntries(
		["vite", "@types/react", "@types/react-dom"].map((name) => [
			name,
			workspace.devDependencies[name],
		]),
	);
	await writeFile(
		resolve(cwd, "package.json"),
		JSON.stringify({
			name: "sketchi-editor-host",
			private: true,
			type: "module",
			dependencies,
			devDependencies,
		}),
	);
	await copyFile(new URL("./published-editor-host.tsx", import.meta.url), resolve(cwd, "main.tsx"));
	await writeFile(
		resolve(cwd, "index.html"),
		`<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Sketchi editor package smoke</title>
<style>
  :root { --accent: #305e7a; }
  body { margin: 24px; background-color: #eff6ff; font-family: system-ui, sans-serif; }
</style>
<div id="root"></div>
<script type="module" src="/main.tsx"></script>
</html>\n`,
	);
	run("pnpm", ["install", "--ignore-scripts", "--prefer-offline"], "inherit");
	const [consumer] = JSON.parse(run("pnpm", ["list", "--prod", "--depth", "Infinity", "--json"]));
	checkForWorkspaceDependencies(consumer);
	await checkUsedDependencies(consumer, tarballs);
	const editorName = "@shpitdev/sketchi-editor";
	await checkConsumerDeclarations(cwd, editorName, { skipLibCheck });
	const publishedEditor = installedDependencies(consumer)[editorName].path;
	const readme = await readFile(resolve(publishedEditor, "README.md"), "utf8");
	const example = /```tsx\n([\s\S]+?)\n```/.exec(readme)?.[1];
	if (!example) throw new Error("Missing the published FlowchartEditor example.");
	await writeFile(resolve(cwd, "readme-flowchart-editor.tsx"), example);

	const hostRequire = createRequire(resolve(cwd, "package.json"));
	const excalidraw = dirname(hostRequire.resolve("@excalidraw/excalidraw"));
	await mkdir(resolve(cwd, "public"));
	await cp(resolve(excalidraw, "fonts"), resolve(cwd, "public/fonts"), { recursive: true });
	const fontLicense = "fonts/Excalifont/LICENSE";
	await copyFile(resolve(publishedEditor, fontLicense), resolve(cwd, "public", fontLicense));
	await writeFile(
		resolve(cwd, "tsconfig.json"),
		JSON.stringify({
			compilerOptions: {
				module: "ESNext",
				moduleResolution: "Bundler",
				target: "ES2024",
				jsx: "react-jsx",
				types: ["vite/client"],
				strict: true,
				skipLibCheck,
				noUncheckedSideEffectImports: true,
				noEmit: true,
			},
			include: ["main.tsx"],
		}),
	);
	run(process.execPath, [tsc], "inherit");
	run("pnpm", ["exec", "vite", "build"], "inherit");
	// Hooks missing from the oldest React fail only when the component renders.
	run(
		process.execPath,
		[
			"--input-type=module",
			"-e",
			`
			import { createElement } from "react";
			import { renderToString } from "react-dom/server";
			import { DrawingEditor } from "${editorName}";
			const scene = { appState: {}, elements: [], files: {} };
			const html = renderToString(createElement(DrawingEditor, { scene, title: "Empty" }));
			if (!html.includes("excalidraw-scene-canvas")) throw new Error("The editor did not render.");
		`,
		],
		"inherit",
	);

	if (process.argv.includes("--preview")) {
		const vite = resolve(dirname(hostRequire.resolve("vite/package.json")), "bin/vite.js");
		const server = spawn(
			process.execPath,
			[vite, "preview", "--host", "127.0.0.1", "--port", "0"],
			{
				cwd,
				stdio: "inherit",
			},
		);
		const stop = () => server.kill();
		process.once("SIGINT", stop);
		process.once("SIGTERM", stop);
		const [code, signal] = await once(server, "exit");
		if (code && code !== 143 && signal !== "SIGTERM")
			throw new Error(`Vite preview exited with ${code}.`);
	}
} finally {
	await rm(cwd, { force: true, recursive: true });
}
