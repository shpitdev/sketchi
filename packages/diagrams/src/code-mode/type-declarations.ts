export interface SharedDeclaration {
	/** Position among the shared declarations of the composed types text. */
	readonly rank: number;
	readonly text: string;
}

export interface OperationDeclarations {
	readonly signature: string;
	readonly own: readonly string[];
	readonly shared: readonly SharedDeclaration[];
}

const declaredName = (declaration: string) => /^type (\w+) = /.exec(declaration)?.[1];

/**
 * The named declaration and everything it references, or nothing when it is not declared.
 * Depth-first order reads top-down: each declaration precedes the types it references.
 */
export function declarationsFrom(declarations: readonly string[], name: string): readonly string[] {
	const byName = new Map(
		declarations.flatMap((declaration) => {
			const declared = declaredName(declaration);
			return declared ? [[declared, declaration] as const] : [];
		}),
	);
	const included = new Map<string, string>();
	const visit = (current: string) => {
		const declaration = byName.get(current);
		if (!declaration || included.has(current)) return;
		included.set(current, declaration);
		for (const [reference] of declaration
			.slice(`type ${current} = `.length)
			.matchAll(/\b[A-Z]\w*/g)) {
			visit(reference);
		}
	};
	visit(name);
	return [...included.values()];
}

/** Reference types go after the guidance so models weigh the rules first. */
export function requestTypes(operation: string, declarations: OperationDeclarations): string {
	const request = `${operation.charAt(0).toUpperCase()}${operation.slice(1)}Request`;
	const reachable = declarationsFrom(
		[...declarations.shared.map(({ text }) => text), ...declarations.own],
		request,
	);
	if (reachable.length === 0) throw new Error(`Code Mode types are missing ${request}.`);
	return `Request type:\nsketchi.${operation}(input: ${request})\n${reachable.join("\n")}`;
}

export function composeTypes(
	operations: readonly { readonly declarations: OperationDeclarations }[],
): { readonly declarations: readonly string[]; readonly text: string } {
	const shared = new Set(operations.flatMap((operation) => operation.declarations.shared));
	const declarations = [
		...[...shared].sort((left, right) => left.rank - right.rank).map(({ text }) => text),
		...operations.flatMap((operation) => operation.declarations.own),
	];
	const signatures = operations.map((operation) => operation.declarations.signature);
	return {
		declarations,
		text: `// Generated from the package Code Mode schemas. Do not edit by hand.\ndeclare const sketchi: {\n${signatures.join("\n")}\n};\n\n${declarations.join("\n\n")}\n`,
	};
}
