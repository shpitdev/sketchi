// Text comparisons the family graders share.

/** Compares without case, spaces or punctuation: "Sign up" matches "sign-up". */
export const key = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

/** `found` has the same key as one of `accepted`. */
export const matchesAny = (found: string | undefined, accepted: readonly string[]) =>
	found !== undefined && accepted.some((value) => key(value) === key(found));

/** One accepted value or several, as a list. */
export const list = (value: string | readonly string[] | undefined): readonly string[] =>
	value === undefined ? [] : typeof value === "string" ? [value] : value;

/** Drawn text with every space and line break removed, so wrapping never matters. */
export const withoutSpaces = (text: string | undefined) => (text ?? "").replace(/\s+/gu, "");

/** Drawn text with each run of spaces and line breaks made one space, trimmed. */
export const singleSpaced = (text: string | undefined) => (text ?? "").replace(/\s+/gu, " ").trim();
