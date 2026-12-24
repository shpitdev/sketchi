import { labelLogos, matchIconMentions } from "@sketchi/icon-catalog";

export interface OfferedLogo {
	readonly aliases?: readonly string[];
	readonly alwaysNamed?: true;
	readonly collection?: string;
	readonly name: string;
	readonly slug: string;
}

interface PlaceableNode {
	readonly icon?: { readonly slug: string } | undefined;
	readonly id: string;
	readonly label: string;
}

const logoTerm = (logo: OfferedLogo) => ({
	aliases: logo.aliases ?? [],
	collection: logo.collection ?? "",
	keywords: [],
	name: logo.name,
	slug: logo.slug,
});

function labelNames(
	label: string,
	logo: Parameters<typeof matchIconMentions>[1][number] & { readonly aliases: readonly string[] },
): boolean {
	if (matchIconMentions(label, [logo]).length > 0) return true;
	const words = ` ${label.toLowerCase().replace(/[^\p{L}\p{N}.+#]+/gu, " ")} `;
	return [logo.name, ...logo.aliases].some((name) => words.includes(` ${name.toLowerCase()} `));
}

export const logoNamedInLabel = (label: string, logo: OfferedLogo): boolean =>
	labelNames(label, logoTerm(logo));

export function placeNodeLogos<Node extends PlaceableNode>(
	nodes: readonly Node[],
	logos: readonly OfferedLogo[],
	noun: "node" | "participant" = "node",
): { readonly diagnostics: string[]; readonly nodes: Node[] } {
	const terms = logos.map(logoTerm);
	const offered = new Map(terms.map((term) => [term.slug, term]));
	const alwaysNamed = new Set(logos.filter((logo) => logo.alwaysNamed).map((logo) => logo.slug));
	const labelSlugs = nodes.map(
		(node) => labelLogos(node.label, terms, { alwaysNamed, offered: true }).named[0]?.slug,
	);
	const namedByLabels = new Set(labelSlugs.filter(Boolean));
	const diagnostics: string[] = [];
	const placed = nodes.map((node, index) => {
		const named = labelSlugs[index];
		const chosen = node.icon?.slug;
		const { icon: _icon, ...withoutIcon } = node;
		if (named) {
			if (chosen !== named) {
				diagnostics.push(
					`icon_placed: ${noun} "${node.id}" names ${named}, so it draws that logo${chosen ? ` instead of "${chosen}"` : ""}.`,
				);
			}
			return { ...withoutIcon, icon: { slug: named } } as Node;
		}
		if (!chosen) return node;
		const logo = offered.get(chosen);
		if (logo && labelNames(node.label, logo)) return node;
		diagnostics.push(
			!logo
				? `icon_not_in_prompt: ${noun} "${node.id}" icon "${chosen}" is not a logo the prompt names; the ${noun} renders without a logo.`
				: namedByLabels.has(chosen)
					? `icon_dropped: ${noun} "${node.id}" logo "${chosen}" belongs to the ${noun} whose label names it.`
					: `icon_dropped: ${noun} "${node.id}" logo "${chosen}" is not named by its label "${node.label}".`,
		);
		return withoutIcon as Node;
	});
	return { diagnostics, nodes: placed };
}
