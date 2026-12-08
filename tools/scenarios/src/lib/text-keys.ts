export const key = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

export const matchesAny = (found: string | undefined, accepted: readonly string[]) =>
	found !== undefined && accepted.some((value) => key(value) === key(found));

export const list = (value: string | readonly string[] | undefined): readonly string[] =>
	value === undefined ? [] : typeof value === "string" ? [value] : value;

export const withoutSpaces = (text: string | undefined) => (text ?? "").replace(/\s+/gu, "");

export const singleSpaced = (text: string | undefined) => (text ?? "").replace(/\s+/gu, " ").trim();
