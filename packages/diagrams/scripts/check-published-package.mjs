import { Buffer } from "node:buffer";
import { execFileSync } from "node:child_process";
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { isBuiltin } from "node:module";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build as esbuild } from "esbuild";
import { rolldown } from "rolldown";
import ts from "typescript";
import { build as vite } from "vite";
import { checkConsumerDeclarations } from "../../../tools/npm-packages/check-consumer-declarations.mjs";

const distribution = fileURLToPath(new URL("../../../.memory/npm-packages/dist", import.meta.url));
const host = new URL("./published-flowchart-host.mts", import.meta.url);
const tsc = fileURLToPath(import.meta.resolve("typescript/bin/tsc6"));
const { version: pinnedEffect } = JSON.parse(
	await readFile(new URL(import.meta.resolve("effect/package.json")), "utf8"),
);
const temporary = await mkdtemp(resolve(tmpdir(), "sketchi-published-"));
const esbuildNamespaceBudget = 15 * 1024;

function run(command, args, cwd, stdout = "pipe") {
	return execFileSync(command, args, {
		cwd,
		encoding: "utf8",
		stdio: ["ignore", stdout, "inherit"],
	});
}

const installedDependencies = (entry) => ({ ...entry.dependencies, ...entry.optionalDependencies });

function checkDependencies(packages) {
	for (const entry of packages) {
		for (const [name, dependency] of Object.entries(installedDependencies(entry))) {
			if (
				/^@sketchi\/|^@effect\/ai-|^(?:linkedom|@shpitdev\/sketchi-(?:diagram-generation|cloudflare))$/.test(
					name,
				)
			) {
				throw new Error(`The consumer unexpectedly installed ${name}`);
			}
			checkDependencies([dependency]);
		}
	}
}

async function checkUsedDependencies(consumer, pack) {
	const installed = installedDependencies(consumer);
	const sketchi = installed[pack.name];
	const manifest = JSON.parse(await readFile(resolve(sketchi.path, "package.json"), "utf8"));
	const used = new Set();
	for (const { path } of pack.files) {
		if (!path.endsWith(".js")) continue;
		const shipped = await readFile(resolve(sketchi.path, path), "utf8");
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
	// A bare import is not evidence that Sketchi uses a dependency. Transitive dependencies
	// belong to the packages Sketchi uses and are checked separately for forbidden packages.
	for (const name of new Set([
		...Object.keys(installed).filter((name) => name !== pack.name),
		...Object.keys(installedDependencies(sketchi)),
		...Object.keys(manifest.dependencies ?? {}),
		...Object.keys(manifest.optionalDependencies ?? {}),
		...Object.keys(manifest.peerDependencies ?? {}),
	])) {
		if (!used.has(name)) throw new Error(`The published code does not use ${name}`);
	}
}

const rejectBrowserBuiltins = {
	name: "sketchi:no-browser-builtins",
	resolveId(id) {
		if (isBuiltin(id)) this.error(`The published browser host imports ${id}`);
		return null;
	},
};

async function checkBrowserBundle(cwd) {
	const bundle = await rolldown({
		cwd,
		input: resolve(cwd, "host.mts"),
		platform: "browser",
		plugins: [rejectBrowserBuiltins],
		onLog(level, log, handler) {
			handler(log.code === "UNRESOLVED_IMPORT" ? "error" : level, log);
		},
	});
	try {
		const {
			output: [chunk],
		} = await bundle.generate({ format: "es", codeSplitting: false, minify: true });
		if (chunk.type !== "chunk" || chunk.imports.length || chunk.dynamicImports.length) {
			throw new Error("Expected a standalone flowchart browser bundle.");
		}
		await writeFile(resolve(cwd, "browser.mjs"), chunk.code);
		run(process.execPath, ["browser.mjs"], cwd, "inherit");
		process.stdout.write(
			`Installed flowchart browser host (including Effect): ${String(Buffer.byteLength(chunk.code))} bytes minified\n`,
		);
	} finally {
		await bundle.close();
	}
}

async function bundleWithEsbuild(cwd, entry) {
	const {
		metafile,
		outputFiles: [file],
	} = await esbuild({
		absWorkingDir: cwd,
		entryPoints: [entry],
		platform: "browser",
		format: "esm",
		target: "es2024",
		bundle: true,
		minify: true,
		metafile: true,
		write: false,
	});
	const [output] = Object.values(metafile.outputs);
	if (Object.keys(metafile.outputs).length !== 1 || output.imports.length)
		throw new Error("Expected a standalone esbuild browser bundle.");
	return {
		code: file.text,
		resolvedModules: new Set(Object.keys(metafile.inputs)),
		modules: new Set(
			Object.keys(output.inputs).filter((id) => output.inputs[id].bytesInOutput > 0),
		),
	};
}

async function bundleWithVite(cwd, entry) {
	const { output } = await vite({
		root: cwd,
		configFile: false,
		mode: "production",
		logLevel: "warn",
		plugins: [rejectBrowserBuiltins],
		build: {
			rolldownOptions: { input: entry },
			modulePreload: false,
			target: "es2024",
			minify: true,
			write: false,
		},
	});
	const [chunk] = output;
	if (
		output.length !== 1 ||
		chunk.type !== "chunk" ||
		chunk.imports.length ||
		chunk.dynamicImports.length
	)
		throw new Error("Expected a standalone Vite browser bundle.");
	return {
		code: chunk.code,
		modules: new Set(
			Object.keys(chunk.modules).filter((id) => chunk.modules[id].renderedLength > 0),
		),
	};
}

async function checkFlowchartBundles(cwd) {
	const entry = resolve(cwd, "flowchart-only.mjs");
	const host = resolve(cwd, "browser.mjs");
	const mismatches = [];
	for (const [name, bundle] of Object.entries({
		esbuild: bundleWithEsbuild,
		Vite: bundleWithVite,
	})) {
		async function flowchartBundle(fromRoot) {
			const imports = fromRoot
				? 'import { Flowchart } from "@shpitdev/sketchi";'
				: 'import { buildFlowchart, ArtifactStorageMemory, makeBuildRuntimeEnvironmentLayer } from "@shpitdev/sketchi/flowchart";';
			const api = fromRoot ? "Flowchart." : "";
			await writeFile(
				entry,
				`
				${imports}
				import { Effect, Layer } from "effect";
				const built = await Effect.runPromise(${api}buildFlowchart({
					spec: { title: "Order", nodes: { cart: "Cart", pay: "Pay" }, edges: [["cart", "pay"]] },
				}).pipe(Effect.provide(Layer.mergeAll(
					${api}ArtifactStorageMemory,
					${api}makeBuildRuntimeEnvironmentLayer(),
				))));
				if (!built.ok) throw new Error("The browser host could not build a flowchart");
			`,
			);
			const bundled = await bundle(cwd, entry);
			await writeFile(host, bundled.code);
			run(process.execPath, [host], cwd, "inherit");
			return bundled;
		}
		const subpath = await flowchartBundle(false);
		const root = await flowchartBundle(true);
		const rootBytes = Buffer.byteLength(root.code);
		const subpathBytes = Buffer.byteLength(subpath.code);
		process.stdout.write(
			`${name} flowchart-only browser bundle: ${rootBytes} bytes root, ${subpathBytes} bytes subpath (minified, including Effect)\n`,
		);

		// esbuild may keep unused Flowchart exports, but only from the checked subpath closure.
		const permitted = subpath.resolvedModules ?? subpath.modules;
		const extra = root.modules.difference(permitted);
		const missing = subpath.resolvedModules ? new Set() : subpath.modules.difference(root.modules);
		if (!root.modules.size || extra.size || missing.size) {
			mismatches.push(
				`${name} flowchart graph mismatch. Extra: ${[...extra].join(", ")}; missing: ${[...missing].join(", ")}`,
			);
		}
		if (name === "esbuild" && rootBytes - subpathBytes > esbuildNamespaceBudget) {
			mismatches.push(
				`esbuild root import adds ${rootBytes - subpathBytes} bytes (limit ${esbuildNamespaceBudget}).`,
			);
		}
	}
	if (mismatches.length) throw new Error(mismatches.join("\n"));
}

try {
	const [pack] = JSON.parse(
		run("npm", ["pack", distribution, "--pack-destination", temporary, "--json"], temporary),
	);
	if (!pack.files.some(({ path }) => path === "THIRD-PARTY-NOTICES.md"))
		throw new Error("The tarball is missing its third-party notices.");
	process.stdout.write(
		`${pack.name}@${pack.version}: ${pack.size} bytes packed, ${pack.entryCount} files\n`,
	);
	for (const version of new Set(["4.0.6", pinnedEffect])) {
		const cwd = resolve(temporary, version);
		await mkdir(cwd);
		await writeFile(
			resolve(cwd, "package.json"),
			JSON.stringify({ private: true, type: "module" }),
		);
		await copyFile(host, resolve(cwd, "host.mts"));
		run(
			"pnpm",
			[
				"add",
				"--ignore-scripts",
				"--prefer-offline",
				"--save-exact",
				resolve(temporary, pack.filename),
				`effect@${version}`,
			],
			cwd,
		);
		const consumers = JSON.parse(run("pnpm", ["list", "--depth", "Infinity", "--json"], cwd));
		checkDependencies(consumers);
		await checkUsedDependencies(consumers[0], pack);
		await checkConsumerDeclarations(cwd, pack.name);
		run(
			process.execPath,
			[tsc, "--module", "NodeNext", "--target", "ES2024", "--strict", "host.mts"],
			cwd,
			"inherit",
		);
		run(
			process.execPath,
			[
				"--input-type=module",
				"-e",
				`
			import './host.mjs';
			import * as root from '@shpitdev/sketchi';
			import * as client from '@shpitdev/sketchi/client';
			import * as codeMode from '@shpitdev/sketchi/code-mode';
			import * as drawing from '@shpitdev/sketchi/drawing';
			import * as excalidraw from '@shpitdev/sketchi/drawing/excalidraw';
			import * as svg from '@shpitdev/sketchi/drawing/svg';
			import * as flowchart from '@shpitdev/sketchi/flowchart';
			import effect from 'effect/package.json' with { type: 'json' };
			for (const [name, subpath] of Object.entries({
				Client: client, CodeMode: codeMode, Drawing: drawing, Excalidraw: excalidraw, Flowchart: flowchart, Svg: svg,
			})) {
				if (root[name] !== subpath) throw new Error(name + ' does not re-export its subpath');
			}
			if (client.buildFlowchart !== flowchart.buildFlowchart) throw new Error('Entry points load different flowchart modules');
			if (effect.version !== process.argv[1]) throw new Error('Unexpected installed Effect version');
		`,
				version,
			],
			cwd,
			"inherit",
		);
		process.stdout.write(`Node and published declarations passed on Effect ${version}\n`);
		if (version === pinnedEffect) {
			run(
				process.execPath,
				[
					tsc,
					"--module",
					"ESNext",
					"--moduleResolution",
					"Bundler",
					"--target",
					"ES2024",
					"--strict",
					"--noEmit",
					"host.mts",
				],
				cwd,
				"inherit",
			);
			await checkBrowserBundle(cwd);
			await checkFlowchartBundles(cwd);
		}
	}
} finally {
	await rm(temporary, { force: true, recursive: true });
}
