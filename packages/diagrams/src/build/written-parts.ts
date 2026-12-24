import { Predicate } from "effect";

/** A spec the model may still be writing, so any field can be missing or cut short. */
export type WrittenSpec = Readonly<Record<string, unknown>>;

export interface NamedPart {
	readonly name: string;
	readonly part: unknown;
}

/** The entries written so far of a field that holds parts, as a list or by id. */
export function writtenParts(field: unknown): readonly unknown[] {
	if (Array.isArray(field)) return field;
	return Predicate.isObject(field) ? Object.values(field) : [];
}

export const writtenField = (part: unknown, name: string): unknown =>
	Predicate.isObject(part) ? part[name] : undefined;

/** A part is written as its name, or as an object that carries one. */
export function writtenName(part: unknown): string | undefined {
	const name = Predicate.isObject(part) ? (part["label"] ?? part["name"] ?? part["id"]) : part;
	return typeof name === "string" && name.trim() !== "" ? name : undefined;
}
