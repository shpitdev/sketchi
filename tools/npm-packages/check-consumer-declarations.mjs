import { appendFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import ts from "typescript";

export async function checkConsumerDeclarations(cwd, packageName, { skipLibCheck = false } = {}) {
	const manifest = JSON.parse(
		await readFile(resolve(cwd, "node_modules", packageName, "package.json"), "utf8"),
	);
	const sources = resolve(cwd, "declaration-consumer");
	await mkdir(sources);
	const files = await Promise.all(
		Object.keys(manifest.exports).map(async (subpath, index) => {
			const specifier = subpath === "." ? packageName : `${packageName}${subpath.slice(1)}`;
			const name = subpath === "." ? "root" : subpath.slice(2).replaceAll("/", "-");
			const file = resolve(sources, `${index}-${name}.mts`);
			await writeFile(file, `import * as api from ${JSON.stringify(specifier)};\n`);
			return file;
		}),
	);
	const modes = {
		NodeNext: { module: ts.ModuleKind.NodeNext },
		Bundler: { module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler },
	};
	const options = {
		target: ts.ScriptTarget.ES2024,
		strict: true,
		skipLibCheck,
		declaration: true,
		emitDeclarationOnly: true,
	};
	const imports = ts.createProgram(files, { ...options, ...modes.NodeNext });
	const checker = imports.getTypeChecker();
	for (const file of files) {
		const [statement] = imports.getSourceFile(file).statements;
		const moduleType = checker.getTypeAtLocation(statement.importClause.namedBindings.name);
		const lines = [];
		function collectValues(type, propertyAccess, ancestors) {
			if (ancestors.has(type)) return;
			const visited = new Set(ancestors).add(type);
			for (const property of checker.getPropertiesOfType(type)) {
				const access = `${propertyAccess}[${JSON.stringify(property.getName())}]`;
				lines.push(`export const value${lines.length} = ${access};`);
				const symbol =
					property.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(property) : property;
				// Aliasing a namespace alone can emit typeof import(...) without checking its members.
				if (symbol.flags & ts.SymbolFlags.Module) {
					collectValues(checker.getTypeOfSymbolAtLocation(property, statement), access, visited);
				}
			}
		}
		collectValues(moduleType, "api", new Set());
		await appendFile(file, `${lines.join("\n")}\n`);
	}
	for (const [mode, resolution] of Object.entries(modes)) {
		const compilerOptions = { ...options, ...resolution, outDir: resolve(sources, mode) };
		const host = ts.createCompilerHost(compilerOptions);
		const parsed = new Map();
		const getSourceFile = host.getSourceFile.bind(host);
		host.getSourceFile = (fileName, ...rest) => {
			if (!parsed.has(fileName)) parsed.set(fileName, getSourceFile(fileName, ...rest));
			return parsed.get(fileName);
		};
		for (const file of files) {
			// Compiled alone, so a type this entry cannot name is not borrowed from a sibling entry.
			const program = ts.createProgram([file], compilerOptions, host);
			const checked = ts.getPreEmitDiagnostics(program);
			const diagnostics = checked.length ? checked : program.emit().diagnostics;
			if (diagnostics.length) {
				const details = ts.formatDiagnosticsWithColorAndContext(diagnostics, {
					getCanonicalFileName: (name) => name,
					getCurrentDirectory: () => cwd,
					getNewLine: () => "\n",
				});
				throw new Error(
					`${packageName} consumer declaration emit failed (${mode}, ${file}):\n${details}`,
				);
			}
		}
		process.stdout.write(`${packageName} consumer declaration emit passed (${mode})\n`);
	}
}
