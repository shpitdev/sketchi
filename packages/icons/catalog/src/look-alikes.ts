import { getIconBySlug } from "./catalog";
import lookAlikesJson from "./generated/look-alikes.json" with { type: "json" };
import { markDistance, type MarkFeatures } from "./mark-features";

export const LOOK_ALIKE_RENDER_SIZE = 256;
const MAX_SAME_DRAWING_DISTANCE = 0.02;

export const lookAlikeMarks: Readonly<Record<string, MarkFeatures>> = (
	lookAlikesJson as unknown as { marks: Record<string, MarkFeatures> }
).marks;

function words(value: string): string {
	return value
		.toLowerCase()
		.replace(/[^a-z0-9]+/gu, " ")
		.trim();
}

function brandKey(value: string): string {
	return words(value).replace(/ /gu, "").replace(/\d+$/u, "");
}

function namesMark(name: string, slug: string): boolean {
	const wanted = brandKey(name);
	const icon = getIconBySlug(slug);
	return [slug, icon?.name ?? "", ...(icon?.aliases ?? [])].some(
		(term) => brandKey(term) === wanted,
	);
}

export interface LookAlike {
	readonly slug: string;
	readonly distance: number;
}

export function rankLookAlikes(
	features: MarkFeatures,
	options: { readonly name: string; readonly count: number },
): LookAlike[] {
	const ranked = Object.entries(lookAlikeMarks)
		.map(([slug, mark]) => ({ slug, mark, distance: markDistance(features, mark) }))
		.filter(
			({ slug, distance }) =>
				distance >= MAX_SAME_DRAWING_DISTANCE && !namesMark(options.name, slug),
		)
		.sort((left, right) => left.distance - right.distance || left.slug.localeCompare(right.slug));
	const chosen: typeof ranked = [];
	for (const candidate of ranked) {
		if (chosen.length >= options.count) break;
		if (
			chosen.some((other) => markDistance(other.mark, candidate.mark) < MAX_SAME_DRAWING_DISTANCE)
		)
			continue;
		chosen.push(candidate);
	}
	return chosen.map(({ slug, distance }) => ({
		slug,
		distance: Math.round(distance * 1000) / 1000,
	}));
}
