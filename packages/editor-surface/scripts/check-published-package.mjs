import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { copyFile, cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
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
const cwd = await mkdtemp(resolve(tmpdir(), "sketchi-editor-published-"));
const domCwd = await mkdtemp(resolve(tmpdir(), "sketchi-editor-dom-"));
const editorName = "@shpitdev/sketchi-editor";

function run(dir, command, args, stdout = "pipe") {
	return execFileSync(command, args, {
		cwd: dir,
		encoding: "utf8",
		stdio: ["ignore", stdout, "inherit"],
	});
}

function pack(folder) {
	const [tarball] = JSON.parse(run(cwd, "npm", ["pack", resolve(distribution, folder), "--json"]));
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
		// The editor renders in the browser, though only its host imports React DOM.
		if (used.has("react")) used.add("react-dom");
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

async function serveFonts(dir, consumer) {
	const installed = installedDependencies(consumer)[editorName].path;
	await cp(resolve(installed, "fonts"), resolve(dir, "public/fonts"), { recursive: true });
}

function checkWithoutReact(entry) {
	for (const [name, dependency] of Object.entries(installedDependencies(entry))) {
		if (name === "react" || name === "react-dom")
			throw new Error(`The DOM host installed ${name}.`);
		checkWithoutReact(dependency);
	}
}

const page = (body, script) => `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Sketchi editor package smoke</title>
<style>
  :root { --accent: #305e7a; }
  body { margin: 24px; background-color: #eff6ff; font-family: system-ui, sans-serif; }
</style>
${body}
<script type="module" src="/${script}"></script>
</html>\n`;

const compilerOptions = {
	module: "ESNext",
	moduleResolution: "Bundler",
	target: "ES2024",
	types: ["vite/client"],
	strict: true,
	noUncheckedSideEffectImports: true,
	noEmit: true,
};

const readmeExample = (readme, language) =>
	new RegExp(`\`\`\`${language}\\n([\\s\\S]+?)\\n\`\`\``).exec(readme)?.[1];

function preview(dir) {
	const hostRequire = createRequire(resolve(dir, "package.json"));
	const vite = resolve(dirname(hostRequire.resolve("vite/package.json")), "bin/vite.js");
	const server = spawn(process.execPath, [vite, "preview", "--host", "127.0.0.1", "--port", "0"], {
		cwd: dir,
		stdio: "inherit",
	});
	const stop = () => server.kill();
	process.once("SIGINT", stop);
	process.once("SIGTERM", stop);
	return once(server, "exit").then(([code, signal]) => {
		if (code && code !== 143 && signal !== "SIGTERM")
			throw new Error(`Vite preview exited with ${code}.`);
	});
}

async function checkDomHost(tarballs, readme) {
	const example = readmeExample(readme, "ts");
	if (!example) throw new Error("Missing the published mountDrawingEditor example.");
	await writeFile(
		resolve(domCwd, "package.json"),
		JSON.stringify({
			name: "sketchi-editor-dom-host",
			private: true,
			type: "module",
			dependencies: {
				...Object.fromEntries(
					tarballs.map(({ name, filename }) => [name, `file:${resolve(cwd, filename)}`]),
				),
				effect: effect.version,
			},
			devDependencies: { vite: workspace.devDependencies.vite },
		}),
	);
	await writeFile(resolve(domCwd, "readme-dom-editor.ts"), example);
	await copyFile(
		new URL("./published-order-flow.ts", import.meta.url),
		resolve(domCwd, "order-flow.ts"),
	);
	await copyFile(new URL("./published-dom-host.ts", import.meta.url), resolve(domCwd, "main.ts"));
	await writeFile(
		resolve(domCwd, "index.html"),
		page(
			`<main style="max-width: 918px; margin: 32px auto">
<h1>Order flow</h1>
<div id="root"></div>
<output aria-label="Scene elements"></output>
</main>`,
			"main.ts",
		),
	);
	await writeFile(
		resolve(domCwd, "tsconfig.json"),
		JSON.stringify({ compilerOptions, include: ["main.ts"] }),
	);
	run(domCwd, "pnpm", ["install", "--ignore-scripts", "--prefer-offline"], "inherit");
	const [consumer] = JSON.parse(
		run(domCwd, "pnpm", ["list", "--prod", "--depth", "Infinity", "--json"]),
	);
	checkForWorkspaceDependencies(consumer);
	checkWithoutReact(consumer);
	await checkUsedDependencies(consumer, tarballs);
	await serveFonts(domCwd, consumer);
	run(domCwd, process.execPath, [tsc], "inherit");
	run(domCwd, "pnpm", ["exec", "vite", "build"], "inherit");
	// Server rendering imports the entry before any page exists.
	run(
		domCwd,
		process.execPath,
		["--input-type=module", "-e", `await import("${editorName}/dom");`],
		"inherit",
	);
	process.stdout.write(`${editorName}/dom built without React\n`);
}

try {
	const tarballs = [pack("dist"), pack("editor")];
	const dependencies = {
		...Object.fromEntries(tarballs.map(({ name, filename }) => [name, `file:./${filename}`])),
		effect: effect.version,
		react: oldest(editor.peerDependencies.react),
		"react-dom": oldest(editor.peerDependencies["react-dom"]),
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
	await copyFile(
		new URL("./published-order-flow.ts", import.meta.url),
		resolve(cwd, "order-flow.ts"),
	);
	await writeFile(resolve(cwd, "index.html"), page(`<div id="root"></div>`, "main.tsx"));
	run(cwd, "pnpm", ["install", "--ignore-scripts", "--prefer-offline"], "inherit");
	const [consumer] = JSON.parse(
		run(cwd, "pnpm", ["list", "--prod", "--depth", "Infinity", "--json"]),
	);
	checkForWorkspaceDependencies(consumer);
	await checkUsedDependencies(consumer, tarballs);
	await checkConsumerDeclarations(cwd, editorName);
	const publishedEditor = installedDependencies(consumer)[editorName].path;
	const readme = await readFile(resolve(publishedEditor, "README.md"), "utf8");
	const example = readmeExample(readme, "tsx");
	if (!example) throw new Error("Missing the published FlowchartEditor example.");
	await writeFile(resolve(cwd, "readme-flowchart-editor.tsx"), example);

	await serveFonts(cwd, consumer);
	await writeFile(
		resolve(cwd, "tsconfig.json"),
		JSON.stringify({
			compilerOptions: { ...compilerOptions, jsx: "react-jsx" },
			include: ["main.tsx"],
		}),
	);
	run(cwd, process.execPath, [tsc], "inherit");
	run(cwd, "pnpm", ["exec", "vite", "build"], "inherit");
	// Hooks missing from the oldest React fail only when the component renders.
	run(
		cwd,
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

	await checkDomHost(tarballs, readme);

	if (process.argv.includes("--preview")) await preview(cwd);
	if (process.argv.includes("--preview-dom")) await preview(domCwd);
} finally {
	await rm(cwd, { force: true, recursive: true });
	await rm(domCwd, { force: true, recursive: true });
}
