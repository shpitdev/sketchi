export type HashTraversal = "characters" | "utf16";

export function fnv1a32(text: string, format: "seed", traversal?: HashTraversal): number;
export function fnv1a32(text: string, format: "hex", traversal?: HashTraversal): string;
/**
 * Character traversal hashes only the first UTF-16 unit of each character;
 * stored SVG and element identities depend on it.
 */
export function fnv1a32(
	text: string,
	format: "hex" | "seed",
	traversal: HashTraversal = "characters",
): string | number {
	let hash = 2166136261;
	for (let index = 0; index < text.length; index += 1) {
		hash ^= text.charCodeAt(index);
		hash = Math.imul(hash, 16777619);
		if (traversal === "characters" && (text.codePointAt(index) ?? 0) > 0xffff) {
			index += 1;
		}
	}
	return format === "seed" ? Math.abs(hash) || 1 : (hash >>> 0).toString(16).padStart(8, "0");
}
