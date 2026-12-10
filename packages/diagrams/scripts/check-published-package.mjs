import { Buffer } from "node:buffer";
import { execFileSync } from "node:child_process";
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { isBuiltin } from "node:module";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { rolldown } from "rolldown";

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

function checkDependencies(packages) {
	for (const entry of packages) {
		for (const [name, dependency] of Object.entries(entry.dependencies ?? {})) {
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
		checkDependencies(JSON.parse(run("pnpm", ["list", "--depth", "Infinity", "--json"], cwd)));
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
