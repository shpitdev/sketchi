import { CanvasSpec } from "@sketchi/drawing";
import { slug } from "@sketchi/diagrams/ids";

import { isCanonicalDocumentType } from "@sketchi/diagrams/build";
import {
	DIAGRAM_TYPES,
	familyForType,
	type CanonicalDiagramDocument,
	type CanonicalValidationError,
} from "@sketchi/diagrams/family-registry";
import { Effect, Predicate, Schema, SchemaIssue } from "effect";

import { CliInputError, CliValidationError } from "./errors";

function pathForIssue(path: ReadonlyArray<PropertyKey>): string {
	if (path.length === 0) return "document";
	return path.map((part) => (typeof part === "number" ? `[${part}]` : String(part))).join(".");
}

function isPropertyKey(value: unknown): value is PropertyKey {
	return typeof value === "string" || typeof value === "number" || typeof value === "symbol";
}

function pathSegment(value: unknown): PropertyKey | undefined {
	if (isPropertyKey(value)) return value;
	if (value !== null && typeof value === "object" && "key" in value) {
		return isPropertyKey(value.key) ? value.key : undefined;
	}
	return undefined;
}

export type { CanonicalDiagramDocument };

export type CanvasDiagramDocument = {
	readonly type: "canvas";
	readonly spec: CanvasSpec;
};

export type DiagramDocument = CanonicalDiagramDocument | CanvasDiagramDocument;

const formatSchemaIssue = SchemaIssue.makeFormatterStandardSchemaV1();
/** `a, b, or c` for a list of alternatives. */
export function alternativeList(values: readonly string[]): string {
	if (values.length < 2) return values.join("");
	return `${values.slice(0, -1).join(", ")}${values.length > 2 ? "," : ""} or ${values.at(-1)}`;
}

const canonicalTypeList = alternativeList(DIAGRAM_TYPES.map((type) => `"${type}"`));
const canonicalDocumentHint = `Use ${alternativeList(
	DIAGRAM_TYPES.map((type) => `{"type":"${type}","spec":...}`),
)}.`;

const decodeCanvasSpec = Schema.decodeUnknownEffect(CanvasSpec, {
	errors: "all",
});

function validationError(details: ReadonlyArray<string>) {
	return CliValidationError.make({
		message: "The canonical diagram document is invalid.",
		hint: canonicalDocumentHint,
		details,
	});
}

function schemaDetails(issue: SchemaIssue.Issue): ReadonlyArray<string> {
	return formatSchemaIssue(issue).issues.map((detail) => {
		const path = (detail.path ?? []).flatMap((segment) => {
			const normalized = pathSegment(segment);
			return normalized === undefined ? [] : [normalized];
		});
		return `${pathForIssue(["spec", ...path])}: ${detail.message}`;
	});
}

function canvasDocument(spec: CanvasSpec): CanvasDiagramDocument {
	return { type: "canvas", spec };
}

function documentFields(
	input: unknown,
): { readonly type: unknown; readonly spec: unknown } | undefined {
	if (!Predicate.isObject(input) || !("type" in input) || !("spec" in input)) {
		return undefined;
	}
	return { type: input["type"], spec: input["spec"] };
}

export const decodeCanonicalDiagramDocument = Effect.fn("sketchi.cli.document.decodeCanonical")(
	function* (input: unknown) {
		const fields = documentFields(input);
		if (!fields) {
			return yield* validationError(["document: Expected an object with type and spec."]);
		}
		if (isCanonicalDocumentType(fields.type)) {
			const type = fields.type;
			const decoded: Effect.Effect<
				CanonicalDiagramDocument,
				Schema.SchemaError | CanonicalValidationError
			> = familyForType(type).decodeDocument(fields.spec);
			return yield* decoded.pipe(
				Effect.mapError((error) =>
					validationError(
						error._tag === "SchemaError" ? schemaDetails(error.issue) : [error.message],
					),
				),
			);
		}
		return yield* validationError([`document.type: Expected ${canonicalTypeList}.`]);
	},
);

export const parseJsonDocument = Effect.fn("sketchi.cli.document.parseJson")(function* (
	text: string,
) {
	const input = yield* parseJsonText(text, () =>
		CliInputError.make({
			code: "invalid_json",
			message: "The input is not valid JSON.",
			hint: "Pass one complete canonical document object.",
		}),
	);

	return yield* decodeCanonicalDiagramDocument(input);
});

/** Decode every document shape that the local store can own. */
export const decodeStoredDiagramDocument = Effect.fn("sketchi.cli.document.decodeStored")(
	function* (input: unknown) {
		const fields = documentFields(input);
		if (fields?.type !== "canvas") {
			return yield* decodeCanonicalDiagramDocument(input);
		}
		const spec = yield* decodeCanvasSpec(fields.spec).pipe(
			Effect.mapError((error) =>
				validationError(
					error._tag === "SchemaError" ? schemaDetails(error.issue) : [error.message],
				),
			),
		);
		return canvasDocument(spec);
	},
);

/** Decodes unknown input against a schema, reporting every issue; a mismatch fails with `onError`. */
export function decodeOr<S extends Schema.Decoder<unknown>, E>(
	schema: S,
	onError: (error: Schema.SchemaError) => E,
): (input: unknown) => Effect.Effect<S["Type"], E, S["DecodingServices"]> {
	const decode = Schema.decodeUnknownEffect(schema, { errors: "all", reportInput: true });
	return (input) => decode(input).pipe(Effect.mapError(onError));
}

const decodeJsonText = Schema.decodeUnknownEffect(Schema.fromJsonString(Schema.Unknown));

/** Parses JSON text; malformed text fails with `onError()`. */
export function parseJsonText<E>(text: string, onError: () => E): Effect.Effect<unknown, E> {
	return decodeJsonText(text).pipe(Effect.mapError(onError));
}

export function encodeJson(value: unknown): string {
	return `${JSON.stringify(value, null, 2)}\n`;
}

export function documentId(document: CanonicalDiagramDocument): string {
	const explicitId = document.spec.id?.trim();
	if (explicitId) return explicitId;
	return slug(document.spec.title.trim()) || `sketchi-${document.type}`;
}

export function validateStorageId(id: string): Effect.Effect<string, CliValidationError> {
	if (/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/.test(id)) {
		return Effect.succeed(id);
	}
	return Effect.fail(
		CliValidationError.make({
			message: `Diagram id "${id}" is not safe for local storage.`,
			hint: "Use 1-128 ASCII letters, digits, dots, underscores, or hyphens; start with a letter or digit.",
			details: ["spec.id"],
		}),
	);
}
