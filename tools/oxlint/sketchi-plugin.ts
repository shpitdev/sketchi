import { definePlugin, defineRule } from "@oxlint/plugins";
import type { Context, ESTree, Variable } from "@oxlint/plugins";

const reactModule = "react";
const reactEffectHooks: ReadonlySet<string> = new Set([
	"useEffect",
	"useInsertionEffect",
	"useLayoutEffect",
]);

type Node = ESTree.Node;

function moduleExportName(node: Node): string | undefined {
	if (node.type === "Identifier") return node.name;
	if (node.type === "Literal" && typeof node.value === "string") {
		return node.value;
	}
	return undefined;
}

function staticMemberName(node: ESTree.MemberExpression): string | undefined {
	if (!node.computed) {
		return node.property.type === "Identifier" ? node.property.name : undefined;
	}
	if (node.property.type === "Literal" && typeof node.property.value === "string") {
		return node.property.value;
	}
	if (node.property.type === "TemplateLiteral" && node.property.expressions.length === 0) {
		return node.property.quasis[0]?.value.cooked ?? undefined;
	}
	return undefined;
}

type DestructuringProperty = ESTree.AssignmentTargetProperty | ESTree.BindingProperty;

function propertyKeyName(node: DestructuringProperty): string | undefined {
	if (!node.computed) return moduleExportName(node.key);
	return node.key.type === "Literal" && typeof node.key.value === "string"
		? node.key.value
		: undefined;
}

/**
 * A namespace reference that cannot reach a hook at runtime: types, JSX member
 * tags, and value-discarding operators, such as `React.ReactNode`,
 * `typeof React`, `<React.Fragment>`, or `void React`.
 */
function isInertNamespaceUse(identifier: Node, parent: Node): boolean {
	return (
		(parent.type === "TSQualifiedName" && parent.left === identifier) ||
		(parent.type === "TSTypeQuery" && parent.exprName === identifier) ||
		(parent.type === "JSXMemberExpression" && parent.object === identifier) ||
		(parent.type === "UnaryExpression" &&
			(parent.operator === "void" || parent.operator === "typeof"))
	);
}

/**
 * Keeps direct React effect hooks out of product code. Bindings are resolved
 * through scope analysis, so renamed imports, namespace or default imports,
 * computed members, destructuring, namespace aliases, detached references,
 * and re-exports are all reported at the site that obtains the hook. Any other
 * use of React's namespace (exporting, spreading, assigning, or passing it) is
 * reported too, because the hooks would escape this analysis.
 */
const noReactEffects = defineRule({
	meta: {
		type: "problem",
		docs: {
			description: "Disallow direct React effect hooks outside reviewed synchronization adapters.",
		},
		messages: {
			reactEffect:
				"Avoid {{name}} in product code. Derive values during render, react to changes in event handlers, compose state and workflows with Effect atoms, or subscribe with useSyncExternalStore. Isolate unavoidable third-party synchronization behind a reasoned `oxlint-disable-next-line sketchi/no-react-effects -- <why>`.",
			reactEffectReexport:
				"Do not re-export React effect hooks; a local re-export would hide {{name}} from this rule.",
			reactNamespaceEscape:
				"Use React's namespace only for member access here. Exporting, spreading, assigning, or passing it would hide its effect hooks from this rule.",
			reactNamespaceReexport:
				"Do not re-export React's namespace or default export; a local re-export would hide its effect hooks from this rule.",
		},
		schema: [],
	},
	create(context: Context) {
		const report = (node: Node, name: string): void => {
			context.report({ node, messageId: "reactEffect", data: { name } });
		};

		const visitedNamespaces = new Set<Variable>();

		const reportHookReferences = (variable: Variable, name: string): void => {
			for (const reference of variable.references) {
				if (reference.init) continue;
				report(reference.identifier, name);
			}
		};

		const reportDestructuredHooks = (
			pattern: ESTree.ObjectAssignmentTarget | ESTree.ObjectPattern,
		): void => {
			for (const property of pattern.properties) {
				if (property.type !== "Property") continue;
				const name = propertyKeyName(property);
				if (name && reactEffectHooks.has(name)) report(property, name);
			}
		};

		const trackNamespace = (variable: Variable): void => {
			if (visitedNamespaces.has(variable)) return;
			visitedNamespaces.add(variable);

			for (const reference of variable.references) {
				if (reference.init || reference.isWrite()) continue;
				const identifier = reference.identifier;
				// The classic JSX transform's implicit React use points at the binding.
				if (variable.identifiers.includes(identifier)) continue;
				const parent = identifier.parent;

				if (isInertNamespaceUse(identifier, parent)) continue;

				if (parent.type === "MemberExpression" && parent.object === identifier) {
					const name = staticMemberName(parent);
					if (name && reactEffectHooks.has(name)) report(parent, name);
					continue;
				}

				if (parent.type === "VariableDeclarator" && parent.init === identifier) {
					if (parent.id.type === "ObjectPattern") {
						reportDestructuredHooks(parent.id);
					} else {
						for (const alias of context.sourceCode.getDeclaredVariables(parent)) {
							trackNamespace(alias);
						}
					}
					continue;
				}

				if (
					parent.type === "AssignmentExpression" &&
					parent.right === identifier &&
					parent.left.type === "ObjectPattern"
				) {
					reportDestructuredHooks(parent.left);
					continue;
				}

				context.report({ node: identifier, messageId: "reactNamespaceEscape" });
			}
		};

		return {
			ImportDeclaration(node) {
				if (node.source.value !== reactModule || node.importKind === "type") {
					return;
				}

				for (const specifier of node.specifiers) {
					if (specifier.type === "ImportSpecifier") {
						if (specifier.importKind === "type") continue;
						const name = moduleExportName(specifier.imported);
						if (!name || !reactEffectHooks.has(name)) continue;
						for (const variable of context.sourceCode.getDeclaredVariables(specifier)) {
							reportHookReferences(variable, name);
						}
						continue;
					}

					for (const variable of context.sourceCode.getDeclaredVariables(specifier)) {
						trackNamespace(variable);
					}
				}
			},
			ImportExpression(node) {
				if (node.source.type !== "Literal" || node.source.value !== reactModule) {
					return;
				}
				const awaited = node.parent.type === "AwaitExpression" ? node.parent : undefined;
				const declarator = awaited?.parent;
				if (declarator?.type !== "VariableDeclarator" || declarator.init !== awaited) {
					return;
				}
				if (declarator.id.type === "ObjectPattern") {
					reportDestructuredHooks(declarator.id);
					return;
				}
				for (const variable of context.sourceCode.getDeclaredVariables(declarator)) {
					trackNamespace(variable);
				}
			},
			ExportNamedDeclaration(node) {
				if (node.source?.value !== reactModule || node.exportKind === "type") {
					return;
				}
				for (const specifier of node.specifiers) {
					if (specifier.exportKind === "type") continue;
					const name = moduleExportName(specifier.local);
					if (name === "default") {
						context.report({
							node: specifier,
							messageId: "reactNamespaceReexport",
						});
					} else if (name && reactEffectHooks.has(name)) {
						context.report({
							node: specifier,
							messageId: "reactEffectReexport",
							data: { name },
						});
					}
				}
			},
			ExportAllDeclaration(node) {
				if (node.source.value !== reactModule || node.exportKind === "type") {
					return;
				}
				if (node.exported) {
					context.report({ node, messageId: "reactNamespaceReexport" });
					return;
				}
				context.report({
					node,
					messageId: "reactEffectReexport",
					data: { name: "React's effect hooks" },
				});
			},
		};
	},
});

interface RestrictedImportTypeOptions {
	readonly modules: ReadonlyArray<{
		readonly message: string;
		readonly name: string;
	}>;
}

/**
 * `no-restricted-imports` does not inspect `import("…")` types, so a type
 * query such as `typeof import("effect")` would bypass the import policy.
 * Each restricted module covers its subpaths, and a scope such as `@effect`
 * covers every package in it.
 */
const noRestrictedImportTypes = defineRule({
	meta: {
		type: "problem",
		docs: {
			description: "Apply the repository's import restrictions to TypeScript import types.",
		},
		messages: {
			restricted: "'{{specifier}}' import type is restricted. {{message}}",
		},
		schema: [
			{
				type: "object",
				properties: {
					modules: {
						type: "array",
						items: {
							type: "object",
							properties: {
								message: { type: "string" },
								name: { type: "string" },
							},
							required: ["message", "name"],
							additionalProperties: false,
						},
					},
				},
				required: ["modules"],
				additionalProperties: false,
			},
		],
	},
	create(context: Context) {
		const options = context.options[0] as RestrictedImportTypeOptions | undefined;
		const modules = options?.modules ?? [];
		return {
			TSImportType(node) {
				const specifier = node.source.value;
				const restricted = modules.find(
					({ name }) => specifier === name || specifier.startsWith(`${name}/`),
				);
				if (!restricted) return;
				context.report({
					node: node.source,
					messageId: "restricted",
					data: { message: restricted.message, specifier },
				});
			},
		};
	},
});

const relativeCodeModule = /^\.{1,2}\/.*\.(?:js|jsx|ts|tsx|mts|cts)$/u;

/**
 * `import/extensions` checks import and export declarations only, so an
 * `import("./x.js")` expression or type would bring the ending back. Relative
 * code modules are imported without one; other endings (`.mjs`, `.json`) stay.
 */
const extensionlessImportExpressions = defineRule({
	meta: {
		type: "problem",
		docs: {
			description:
				"Import relative code modules without their extension in import() and import types.",
		},
		messages: {
			extension: "Import '{{specifier}}' without its file extension.",
		},
		schema: [],
	},
	create(context: Context) {
		const check = (source: Node) => {
			// A template without substitutions is as static as a string literal.
			const specifier =
				source.type === "Literal" && typeof source.value === "string"
					? source.value
					: source.type === "TemplateLiteral" && source.expressions.length === 0
						? source.quasis[0]?.value.cooked
						: undefined;
			if (!specifier || !relativeCodeModule.test(specifier)) return;
			context.report({ node: source, messageId: "extension", data: { specifier } });
		};
		return {
			ImportExpression(node) {
				check(node.source);
			},
			TSImportType(node) {
				check(node.source);
			},
		};
	},
});

/**
 * An app module that only re-exports other modules is a barrel. Apps import a
 * component from its own file, so the folder tree stays the map of the code.
 */
const noAppBarrels = defineRule({
	meta: {
		type: "suggestion",
		docs: { description: "Disallow re-export-only index files in apps." },
		messages: {
			barrel: "Delete this re-export-only index.ts and import from the component's own file.",
		},
		schema: [],
	},
	create(context: Context) {
		return {
			Program(node) {
				const reexportOnly =
					node.body.length > 0 &&
					node.body.every(
						(statement) =>
							statement.type === "ExportAllDeclaration" ||
							(statement.type === "ExportNamedDeclaration" && statement.source !== null),
					);
				if (reexportOnly) context.report({ node, messageId: "barrel" });
			},
		};
	},
});

/** `X` when `node` is `typeof X === "object"` (or `!==` when `negated`), else undefined. */
function typeofObjectSubject(node: Node, negated: boolean): string | undefined {
	if (node.type !== "BinaryExpression") return undefined;
	if (node.operator !== (negated ? "!==" : "===")) return undefined;
	const [check, literal] =
		node.left.type === "UnaryExpression" ? [node.left, node.right] : [node.right, node.left];
	if (check.type !== "UnaryExpression" || check.operator !== "typeof") return undefined;
	if (literal.type !== "Literal" || literal.value !== "object") return undefined;
	return expressionText(check.argument);
}

/**
 * `X` when `node` is `Array.isArray(X)`, or `!Array.isArray(X)` when `negated` is false. `arrays`
 * holds the names that are the array module: the global `Array` and effect's `Array` imports.
 */
function isArraySubject(
	node: Node,
	negated: boolean,
	arrays: ReadonlySet<string>,
): string | undefined {
	let call = node;
	if (!negated) {
		if (node.type !== "UnaryExpression" || node.operator !== "!") return undefined;
		call = node.argument;
	}
	if (call.type !== "CallExpression" || call.callee.type !== "MemberExpression") return undefined;
	if (call.callee.object.type !== "Identifier" || !arrays.has(call.callee.object.name))
		return undefined;
	if (staticMemberName(call.callee) !== "isArray") return undefined;
	const argument = call.arguments[0];
	return argument ? expressionText(argument) : undefined;
}

/**
 * `X` when `node` excludes null: `X !== null`, `X != null` or a truthy `X`/`Boolean(X)`; when
 * `negated`, the inclusion `X === null`, `X == null`, `!X` or `!Boolean(X)`.
 */
function nullCheckSubject(node: Node, negated: boolean): string | undefined {
	if (node.type === "BinaryExpression") {
		const operators = negated ? ["===", "=="] : ["!==", "!="];
		if (!operators.includes(node.operator)) return undefined;
		const isNull = (side: Node) => side.type === "Literal" && side.value === null;
		if (isNull(node.right)) return expressionText(node.left);
		if (isNull(node.left)) return expressionText(node.right);
		return undefined;
	}
	let truthy: Node = node;
	if (negated) {
		if (node.type !== "UnaryExpression" || node.operator !== "!") return undefined;
		truthy = node.argument;
	}
	if (
		truthy.type === "CallExpression" &&
		truthy.callee.type === "Identifier" &&
		truthy.callee.name === "Boolean" &&
		truthy.arguments[0]
	)
		return expressionText(truthy.arguments[0]);
	return expressionText(truthy);
}

function expressionText(node: Node): string | undefined {
	if (node.type === "Identifier") return node.name;
	if (node.type === "MemberExpression") {
		const object = expressionText(node.object);
		const name = staticMemberName(node);
		return object !== undefined && name !== undefined ? `${object}.${name}` : undefined;
	}
	return undefined;
}

function logicalOperands(node: Node, operator: "&&" | "||"): Node[] {
	return node.type === "LogicalExpression" && node.operator === operator
		? [...logicalOperands(node.left, operator), ...logicalOperands(node.right, operator)]
		: [node];
}

/**
 * `typeof x === "object" && x !== null && !Array.isArray(x)` is `Predicate.isObject(x)`
 * from effect. Hand-rolled copies of it drift into a dozen `isRecord` helpers. A check that
 * keeps null, or calls some other `isArray`, is not this predicate and is left alone.
 */
const preferPredicateIsObject = defineRule({
	meta: {
		type: "suggestion",
		docs: { description: "Use Predicate.isObject instead of a hand-rolled plain-object check." },
		messages: {
			isObject:
				"Use Predicate.isObject({{subject}}) from effect instead of checking typeof, null and Array.isArray by hand.",
		},
		schema: [],
	},
	create(context: Context) {
		const arrays = new Set(["Array"]);
		return {
			ImportDeclaration(node) {
				if (node.source.value !== "effect") return;
				for (const specifier of node.specifiers)
					if (
						specifier.type === "ImportSpecifier" &&
						moduleExportName(specifier.imported) === "Array"
					)
						arrays.add(specifier.local.name);
			},
			LogicalExpression(node) {
				if (node.parent.type === "LogicalExpression" && node.parent.operator === node.operator)
					return;
				if (node.operator !== "&&" && node.operator !== "||") return;
				const negated = node.operator === "||";
				const operands = logicalOperands(node, node.operator);
				const subjects = (read: (operand: Node) => string | undefined) =>
					new Set(operands.flatMap((operand) => read(operand) ?? []));
				const objects = subjects((operand) => typeofObjectSubject(operand, negated));
				const nonNull = subjects((operand) => nullCheckSubject(operand, negated));
				const subject = operands
					.map((operand) => isArraySubject(operand, negated, arrays))
					.find(
						(candidate) =>
							candidate !== undefined && objects.has(candidate) && nonNull.has(candidate),
					);
				if (subject !== undefined)
					context.report({ node, messageId: "isObject", data: { subject } });
			},
		};
	},
});

export default definePlugin({
	meta: { name: "sketchi" },
	rules: {
		"extensionless-import-expressions": extensionlessImportExpressions,
		"no-app-barrels": noAppBarrels,
		"no-react-effects": noReactEffects,
		"no-restricted-import-types": noRestrictedImportTypes,
		"prefer-predicate-is-object": preferPredicateIsObject,
	},
});
