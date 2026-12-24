import "@tanstack/react-start/server-only";

import type { OfferedLogo } from "@sketchi/diagram-generation/offered-logos";

import { logosInLabel, type LabelLogo } from "../build/icon-catalog.server";

/** Suites name their products with everyday words: "Training", "Endpoints", "Analytics", "Lambda". */
const SUITES = [
	{ collections: ["aws", "aws-resources"], vendor: /\b(?:aws|amazon)\b/iu },
	{ collections: ["gcp", "gcp-products"], vendor: /\b(?:gcp|google)\b/iu },
	{ collections: ["databricks"], vendor: /\bdatabricks\b/iu },
	{ collections: ["palantir"], vendor: /\b(?:palantir|foundry)\b/iu },
	{ collections: ["snowflake"], vendor: /\bsnowflake\b/iu },
];

function isTrusted(logo: LabelLogo, label: string, offered: readonly OfferedLogo[]): boolean {
	const suite = SUITES.find(({ collections }) => collections.includes(logo.collection));
	if (!suite) return logo.distinctive;
	return (
		suite.vendor.test(label) ||
		offered.some(
			({ collection, name }) =>
				(collection !== undefined && suite.collections.includes(collection)) ||
				suite.vendor.test(name),
		)
	);
}

/** The logo to draw for a label, and the one a build with logos on would draw by itself. */
export function trustedLabelLogo(label: string, offered: readonly OfferedLogo[]) {
	const logos = logosInLabel(label);
	return {
		trusted: logos.find((logo) => isTrusted(logo, label, offered))?.slug,
		byItself: logos[0]?.slug,
	};
}
