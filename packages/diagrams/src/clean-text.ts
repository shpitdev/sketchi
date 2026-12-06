import { Predicate, String as Str } from "effect";
/**
 * gemini-flash-lite sometimes welds the next JSON key onto the previous
 * string value inside tool-call args ("start-node,kind:", "pass,source:").
 * Strip those trailing key fragments so one sloppy generation doesn't
 * poison the whole attempt loop.
 */
const TRAILING_KEY_FRAGMENT =
	/[,;]\s*(?:id|label|kind|group|source|target|title|direction|nodes|edges)\s*:?\s*$/i;

export function cleanToolString(value: string): string {
	let cleaned = value.trim();
	for (;;) {
		const next = cleaned.replace(TRAILING_KEY_FRAGMENT, "").trim();
		if (next === cleaned) {
			return cleaned;
		}
		cleaned = next;
	}
}

/** Stable ids, with each caller's explicit length and Unicode policy. */
export function slug(
	value: string,
	options: {
		readonly maxLength?: number;
		readonly normalize?: "before-lowercase" | "after-lowercase";
		readonly trimEnd?: boolean;
		readonly unicode?: boolean;
	} = {},
): string {
	const lower = Str.toLowerCase(
		options.normalize === "before-lowercase" ? Str.normalize("NFKD")(value) : value,
	);
	const text = options.normalize === "after-lowercase" ? Str.normalize("NFKD")(lower) : lower;
	const result = Str.slice(
		0,
		options.maxLength ?? 48,
	)(
		Str.replace(
			/^-+|-+$/g,
			"",
		)(Str.replace(options.unicode ? /[^\p{L}\p{N}]+/gu : /[^a-z0-9]+/g, "-")(text)),
	);
	return options.trimEnd ? Str.replace(/-+$/g, "")(result) : result;
}

/** The first of `keys` a shorthand record sets, removed from `rest`. */
export function take(rest: Record<string, unknown>, keys: readonly string[]): unknown {
	let found: unknown;
	for (const key of keys) {
		if (found === undefined && rest[key] !== undefined) found = rest[key];
		delete rest[key];
	}
	return found;
}

/** `base`, or `base-2`, `base-3`… when taken; the id returned is marked used. */
export function uniqueId(
	base: string,
	used: { has(id: string): boolean; add(id: string): unknown },
): string {
	let id = base;
	for (let suffix = 2; used.has(id); suffix += 1) id = `${base}-${suffix}`;
	used.add(id);
	return id;
}

/** Give each object in `list` without an id a unique one from `baseOf`, keeping the ids it has. */
export function withMissingIds(
	list: readonly unknown[],
	baseOf: (entry: Record<string, unknown>) => string,
): unknown[] {
	const used = new Set(
		list.flatMap((entry) =>
			Predicate.isObject(entry) && typeof entry["id"] === "string" ? [entry["id"]] : [],
		),
	);
	return list.map((entry) => {
		if (!Predicate.isObject(entry)) return entry;
		if (typeof entry["id"] === "string" && entry["id"].length > 0) return entry;
		return { ...entry, id: uniqueId(baseOf(entry), used) };
	});
}
