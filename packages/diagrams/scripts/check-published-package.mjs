import { Buffer } from "node:buffer";
import { execFileSync } from "node:child_process";
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { isBuiltin } from "node:module";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { rolldown } from "rolldown";
import ts from "typescript";

const distribution = fileURLToPath(new URL("../../../.memory/npm-packages/dist", import.meta.url));
const host = new URL("./published-flowchart-host.mts", import.meta.url);
const tsc = fileURLToPath(import.meta.resolve("typescript/bin/tsc6"));
const { version: pinnedEffect } = JSON.parse(
	await readFile(new URL(import.meta.resolve("effect/package.json")), "utf8"),
);
const temporary = await mkdtemp(resolve(tmpdir(), "sketchi-published-"));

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

async function checkBrowserBundle(cwd) {
	const bundle = await rolldown({
		cwd,
		input: resolve(cwd, "host.mts"),
		platform: "browser",
		plugins: [
			{
				name: "sketchi:no-browser-builtins",
				resolveId(id) {
					if (isBuiltin(id)) this.error(`The published browser host imports ${id}`);
					return null;
				},
			},
		],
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
			import { buildFlowchart as clientBuild } from '@shpitdev/sketchi/client';
			import { buildFlowchart } from '@shpitdev/sketchi/flowchart';
			import effect from 'effect/package.json' with { type: 'json' };
			if (clientBuild !== buildFlowchart) throw new Error('Entry points load different flowchart modules');
			if (effect.version !== process.argv[1]) throw new Error('Unexpected installed Effect version');
		`,
				version,
			],
			cwd,
			"inherit",
		);
		process.stdout.write(`Node and published declarations passed on Effect ${version}\n`);
		if (version === pinnedEffect) await checkBrowserBundle(cwd);
	}
} finally {
	await rm(temporary, { force: true, recursive: true });
}
