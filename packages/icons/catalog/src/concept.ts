export const CONCEPT_COLLECTION = "concepts";

export interface ConceptIcon {
	readonly slug: string;
	readonly name: string;
	readonly aliases: readonly string[];
	readonly lucide?: string;
}
