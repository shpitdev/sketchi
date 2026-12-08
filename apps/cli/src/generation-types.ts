import { families } from "@sketchi/diagrams/family-registry";

export const GENERATION_TYPE_OPTIONS = families.map((family) => ({
	value: family.type,
	...family.docs.choice,
}));
