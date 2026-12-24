import { Schema } from "effect";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

import { getIconBySlug } from "../src/catalog";
import { CONCEPT_ICONS } from "../src/concepts";
import { LucideIconNode, transcribeLucideIcon } from "../src/lucide-recipes";

// Diagram packages own the recipe format and check every entry draws.
const packageRoot = resolve(import.meta.dirname, "..");
const recipesRoot = resolve(packageRoot, "recipes");
const distRoot = resolve(packageRoot, "dist");

function jsonSlugs(directory: string): string[] {
	return existsSync(directory)
		? readdirSync(directory)
				.filter((file) => file.endsWith(".json"))
				.map((file) => file.slice(0, -".json".length))
				.sort()
		: [];
}

function readRecipe(directory: string, slug: string): unknown {
	return JSON.parse(readFileSync(resolve(directory, `${slug}.json`), "utf8"));
}

const recipes: Record<string, unknown> = {};

const LucideNodes = Schema.fromJsonString(Schema.Record(Schema.String, LucideIconNode));
const lucideNodes = Schema.decodeUnknownSync(LucideNodes)(
	readFileSync(resolve(packageRoot, "pipeline-output/lucide/icon-nodes.json"), "utf8"),
);
const conceptsRoot = resolve(recipesRoot, "concepts");
const drawnConcepts = jsonSlugs(conceptsRoot);
for (const concept of CONCEPT_ICONS) {
	if (getIconBySlug(concept.slug) || Object.hasOwn(recipes, concept.slug)) {
		throw new Error(`Concept ${concept.slug} shares its slug with a mark or another concept.`);
	}
	if (concept.lucide && drawnConcepts.includes(concept.slug)) {
		throw new Error(`Concept ${concept.slug} has both a Lucide icon and a drawn recipe.`);
	}
	if (concept.lucide) {
		const node = lucideNodes[concept.lucide];
		if (!node) {
			throw new Error(
				`Missing Lucide icon ${concept.lucide} for ${concept.slug}. Run pnpm nx run icon-catalog:refresh-lucide.`,
			);
		}
		recipes[concept.slug] = transcribeLucideIcon(concept.lucide, node);
	} else if (drawnConcepts.includes(concept.slug)) {
		recipes[concept.slug] = readRecipe(conceptsRoot, concept.slug);
	} else {
		throw new Error(`Concept ${concept.slug} has neither a Lucide icon nor a drawn recipe.`);
	}
}
for (const slug of drawnConcepts) {
	if (!CONCEPT_ICONS.some((concept) => concept.slug === slug)) {
		throw new Error(`recipes/concepts/${slug}.json draws no concept.`);
	}
}

const brands = jsonSlugs(recipesRoot);
for (const slug of brands) {
	if (getIconBySlug(slug)?.slug !== slug) {
		throw new Error(`Recipe ${slug}.json names no shipped catalog icon.`);
	}
	recipes[slug] = readRecipe(recipesRoot, slug);
}

mkdirSync(distRoot, { recursive: true });
writeFileSync(resolve(distRoot, "native-icons.json"), `${JSON.stringify(recipes)}\n`, "utf8");

process.stdout.write(
	`Built ${CONCEPT_ICONS.length} concept and ${brands.length} brand icon recipes into packages/icons/catalog/dist.\n`,
);
