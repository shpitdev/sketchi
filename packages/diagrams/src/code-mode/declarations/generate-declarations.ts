import { DrawnIconSchema, IconRecipeSchema } from "@sketchi/drawing";
import { Schema } from "effect";
import { GetArtifactRequest, GetArtifactResultSchema } from "../../artifacts/get-artifact-schemas";
import { BuildOptions } from "../../build/artifact-delivery";
import { BuildIssue, BuildIssueCodeSchema, BuildIssueRef } from "../../build/build-issue";
import {
	EditFlowchartRequest,
	EditFlowchartResultSchema,
} from "../../build/edit-flowchart-schemas";
import { toCodeModeJsonSchema } from "../../build/json-schema-export";
import { CreateCanvasRequest, CreateCanvasResultSchema } from "../../canvas/create-canvas-schemas";
import { flowchartBuild } from "../../families/flowchart/build";
import { families } from "../../family-registry";
import { SearchIconsRequest, SearchIconsResultSchema } from "../../icons/search-icons-schemas";
import {
	ApplyDiagramPatchRequest,
	ApplyDiagramPatchResultSchema,
	DiagramSelector,
} from "../../patch/patch-schemas";

const operationContracts: readonly (readonly [
	string,
	{ readonly input: Schema.Top; readonly output: Schema.Top },
])[] = [
	...families.map((family) => [family.operation, family.contracts] as const),
	["editFlowchart", { input: EditFlowchartRequest, output: EditFlowchartResultSchema }],
	["createCanvas", { input: CreateCanvasRequest, output: CreateCanvasResultSchema }],
	["getArtifact", { input: GetArtifactRequest, output: GetArtifactResultSchema }],
	["applyDiagramPatch", { input: ApplyDiagramPatchRequest, output: ApplyDiagramPatchResultSchema }],
	["searchIcons", { input: SearchIconsRequest, output: SearchIconsResultSchema }],
];

const sharedContracts = [
	["IssueCode", BuildIssueCodeSchema],
	["IssueRef", BuildIssueRef],
	["Issue", BuildIssue],
	["BuildOptions", BuildOptions],
	["Quality", flowchartBuild.contracts.accepted.fields.quality],
	[
		"ArtifactFormatRef",
		flowchartBuild.contracts.accepted.fields.artifact.fields.formats.schema.value,
	],
	["Artifact", flowchartBuild.contracts.accepted.fields.artifact],
	["PartialArtifact", flowchartBuild.contracts.rejected.fields.partial.schema],
	["DiagramSelector", DiagramSelector],
	["CanvasElement", CreateCanvasRequest.fields.spec.fields.elements.schema.value],
	["IconRecipe", IconRecipeSchema],
	["DrawnIcon", DrawnIconSchema],
	["CanvasSpec", CreateCanvasRequest.fields.spec],
] as const;

// @effect-diagnostics-next-line schemaSync:off -- Decoding a shipped authoring example synchronously rejects broken static tool docs at load time.
const record = Schema.decodeUnknownSync(Schema.Record(Schema.String, Schema.Unknown));

function canonical(value: unknown): string {
	if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
	if (value && typeof value === "object") {
		return `{${Object.entries(value)
			.filter(([key]) => key !== "$schema")
			.sort(([left], [right]) => left.localeCompare(right))
			.map(([key, entry]) => `${JSON.stringify(key)}:${canonical(entry)}`)
			.join(",")}}`;
	}
	return JSON.stringify(value);
}

const NON_FINITE = ["Infinity", "-Infinity", "NaN"];

/** JSON encodes non-finite numbers as strings; inside the sandbox they are plain numbers. */
function isNumberWithNonFiniteStrings(members: unknown[]): boolean {
	const [numeric, strings] = members.map((member) =>
		member && typeof member === "object" ? record(member) : {},
	);
	const values = strings?.enum;
	return (
		members.length === 2 &&
		(numeric?.type === "number" || numeric?.type === "integer") &&
		strings?.type === "string" &&
		Array.isArray(values) &&
		values.length === NON_FINITE.length &&
		NON_FINITE.every((value) => values.includes(value))
	);
}

function propertyName(name: string): string {
	return /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(name) ? name : JSON.stringify(name);
}

/**
 * JSON constraints remain enforced by the host; declarations describe sandbox JS values.
 * Effect 4.1.4 toCodeDocument cannot emit the owning custom literal declarations without
 * toCode callbacks. Its JSON bridge loses array mutability and spells nonfinite numbers
 * as strings. Replace this formatter after those family-owned declarations are retired.
 */
function jsonSchemaType(
	value: unknown,
	prefix: string,
	shared: ReadonlyMap<string, string> = new Map(),
): string {
	if (value === true) return "unknown";
	if (value === false) return "never";
	const schema = record(value);
	const sharedName = shared.get(canonical(schema));
	if (sharedName) return sharedName;
	const type = (member: unknown) => jsonSchemaType(member, prefix, shared);
	if (typeof schema.$ref === "string") {
		if (!schema.$ref.startsWith("#/$defs/"))
			throw new Error(`Unsupported reference: ${schema.$ref}`);
		return `${prefix}_${schema.$ref.slice("#/$defs/".length)}`;
	}
	if ("const" in schema) return JSON.stringify(schema.const);
	if (Array.isArray(schema.enum)) {
		const values: unknown[] = schema.enum;
		// A union of a shared enum and more literals, such as a family's rejection codes, flattens
		// to one enum; name the shared part rather than spelling it out again.
		const [sharedEnum, sharedEnumName] =
			[...shared].flatMap(([key, name]) => {
				const members = record(JSON.parse(key)).enum;
				return Array.isArray(members) &&
					members.length < values.length &&
					members.every((member) => values.includes(member))
					? [[members, name] as const]
					: [];
			})[0] ?? [];
		const rest = values.filter((entry) => !sharedEnum?.includes(entry));
		return [
			...(sharedEnumName ? [sharedEnumName] : []),
			...rest.map((entry) => JSON.stringify(entry)),
		].join(" | ");
	}
	for (const keyword of ["anyOf", "oneOf"]) {
		const members = schema[keyword];
		if (Array.isArray(members)) {
			if (isNumberWithNonFiniteStrings(members)) return "number";
			return members.map(type).join(" | ");
		}
	}
	if (Array.isArray(schema.allOf))
		return schema.allOf.map((member) => `(${type(member)})`).join(" & ");
	switch (schema.type) {
		case "string":
			return "string";
		case "integer":
		case "number":
			return "number";
		case "boolean":
			return "boolean";
		case "null":
			return "null";
		case "array": {
			if (Array.isArray(schema.prefixItems)) {
				// Elements past minItems are optional; maxItems at the tuple's length closes it.
				const required =
					typeof schema.minItems === "number" ? schema.minItems : schema.prefixItems.length;
				const tuple = schema.prefixItems.map((element, index) => {
					const declared = type(element);
					if (index < required) return declared;
					return declared.includes(" | ") ? `(${declared})?` : `${declared}?`;
				});
				const closed = schema.items === false || schema.maxItems === schema.prefixItems.length;
				if (!closed) tuple.push(`...Array<${type(schema.items ?? {})}>`);
				return `[${tuple.join(", ")}]`;
			}
			return `Array<${type(schema.items ?? {})}>`;
		}
		case "object": {
			const required = Array.isArray(schema.required) ? schema.required : [];
			const fields = Object.entries(record(schema.properties ?? {})).map(
				([name, property]) =>
					`${propertyName(name)}${required.includes(name) ? "" : "?"}: ${type(property)};`,
			);
			if (schema.additionalProperties !== false) {
				fields.push(`[key: string]: ${type(schema.additionalProperties ?? {})};`);
			}
			return `{ ${fields.join(" ")} }`;
		}
		case undefined:
			if (
				Object.keys(schema).every((key) =>
					["$schema", "$defs", "title", "description", "default"].includes(key),
				)
			)
				return "unknown";
			// Fail the drift check rather than silently advertising an unsupported shape.
			throw new Error(`Unsupported Code Mode JSON Schema: ${JSON.stringify(schema)}`);
		default:
			throw new Error(`Unsupported Code Mode JSON Schema type: ${String(schema.type)}`);
	}
}

function jsonSchemaOf(schema: Schema.Top): Record<string, unknown> {
	const { $schema: _, ...json } = toCodeModeJsonSchema(schema);
	if (json.$defs) throw new Error("Shared Code Mode types must not carry definitions.");
	return json;
}

const kebabCase = (name: string) => name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);

const HEADER =
	"// Generated by generate-declarations.ts from the Code Mode schemas. Do not edit by hand.";

/** The source of every `*.generated.ts` module beside this file, by file name. */
export function generatedDeclarationModules(): ReadonlyMap<string, string> {
	const shared = new Map<string, string>();
	// A shared type whose request side differs is declared twice; the two travel together.
	const sharedGroups: { readonly names: readonly string[] }[] = [];
	const sharedDeclarations = new Map<string, string>();
	for (const [name, contract] of sharedContracts) {
		// Results use the type side. Requests use the encoded side, which differs when fields have defaults.
		const result = jsonSchemaOf(Schema.toType(contract));
		const declaration = jsonSchemaType(result, name, shared);
		sharedDeclarations.set(name, `type ${name} = ${declaration};`);
		shared.set(canonical(result), name);
		const input = jsonSchemaOf(Schema.toEncoded(contract));
		const inputDeclaration = jsonSchemaType(input, name, shared);
		if (inputDeclaration === name || inputDeclaration === declaration) {
			shared.set(canonical(input), name);
			sharedGroups.push({ names: [name] });
		} else {
			sharedDeclarations.set(`${name}Input`, `type ${name}Input = ${inputDeclaration};`);
			shared.set(canonical(input), `${name}Input`);
			sharedGroups.push({ names: [name, `${name}Input`] });
		}
	}
	const sharedNames = [...sharedDeclarations.keys()];
	const referenced = (declarations: readonly string[]): readonly string[] => {
		const included = new Set<string>();
		const visit = (text: string) => {
			for (const [reference] of text.matchAll(/\b[A-Z]\w*/g)) {
				const group = sharedGroups.find(({ names }) => names.includes(reference));
				for (const name of group?.names ?? []) {
					if (included.has(name)) continue;
					included.add(name);
					visit(sharedDeclarations.get(name) ?? "");
				}
			}
		};
		declarations.forEach(visit);
		return sharedNames.filter((name) => included.has(name));
	};
	const modules = new Map<string, string>();
	modules.set(
		"shared.generated.ts",
		[
			HEADER,
			'import type { SharedDeclaration } from "../type-declarations";',
			"",
			...sharedNames.map(
				(name, rank) =>
					`export const ${name}: SharedDeclaration = {\n\trank: ${rank},\n\ttext: ${JSON.stringify(sharedDeclarations.get(name))},\n};`,
			),
			"",
		].join("\n"),
	);
	for (const [operation, contracts] of operationContracts) {
		const name = operation.charAt(0).toUpperCase() + operation.slice(1);
		const own: string[] = [];
		// Project inputs before the JSON Schema helper normalizes to the type side.
		for (const [suffix, contract] of [
			["Request", Schema.toEncoded(contracts.input)],
			["Result", Schema.toType(contracts.output)],
		] as const) {
			const alias = `${name}${suffix}`;
			const schema = toCodeModeJsonSchema(contract);
			own.push(`type ${alias} = ${jsonSchemaType(schema, alias, shared)};`);
			for (const [ref, definition] of Object.entries(record(schema.$defs ?? {}))) {
				own.push(`type ${alias}_${ref} = ${jsonSchemaType(definition, alias, shared)};`);
			}
		}
		const sharedReferences = referenced(own);
		modules.set(
			`${kebabCase(operation)}.generated.ts`,
			[
				HEADER,
				'import type { OperationDeclarations } from "../type-declarations";',
				...(sharedReferences.length === 0
					? []
					: [`import { ${sharedReferences.join(", ")} } from "./shared.generated";`]),
				"",
				`export const ${operation}Declarations: OperationDeclarations = {`,
				`\tsignature: ${JSON.stringify(`  ${operation}(input: ${name}Request): Promise<${name}Result>;`)},`,
				`\town: [`,
				...own.map((declaration) => `\t\t${JSON.stringify(declaration)},`),
				`\t],`,
				`\tshared: [${sharedReferences.join(", ")}],`,
				"};",
				"",
			].join("\n"),
		);
	}
	return modules;
}
