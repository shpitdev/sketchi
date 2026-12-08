/**
 * A folded slug must keep resolving: saved diagrams, API and page URLs and recipes still name it,
 * and its published SVG stays in place. Category icons do not fold: they name an area
 * ("Storage", "Marketplace"), not a product.
 */
export const FOLDED_INTO_SLUG: Readonly<Record<string, string>> = {
	"aip-assist-tutorials-app": "training-app",
	"anthos-gcp-legacy": "anthos",
	"apigee-api-platform": "apigee",
	bigquery: "big-query",
	"cloud-run-gcp-legacy": "cloud-run",
	"cloud-spanner-gcp-legacy": "cloud-spanner",
	"cloud-sql-gcp-legacy": "cloud-sql",
	"cloud-storage-gcp-legacy": "cloud-storage",
	"compute-engine-gcp-legacy": "compute-engine",
	copilotgithub: "githubcopilot",
	"default-app": "foundry-applications-portal",
	"google-kubernetes-engine": "gke",
	"looker-gcp-legacy": "looker",
	"mindkit-app": "hivemind-app",
	"ontology-objecttype-app": "palantir-ontology",
	"pipeline-builder-graph-app": "palantir-pipeline",
	"security-command-center-gcp-legacy": "security-command-center",
	"vertexai-gcp-legacy": "vertex-ai",
	"vortex-map-layer-app": "vortex-map-app",
	"workshop-module-app": "palantir-workshop",
};

export function canonicalIconSlug(slug: string): string {
	return Object.hasOwn(FOLDED_INTO_SLUG, slug) ? FOLDED_INTO_SLUG[slug]! : slug;
}
