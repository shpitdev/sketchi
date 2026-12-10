import { type ArtifactStorage } from "../artifacts/artifact-storage";
import { buildResponse } from "../build/family-build-pipeline";
import { type BuildRuntimeEnvironment } from "../build/host-environment";
import { searchIcons } from "../icons/search-icons";
import { SearchIconsRequest, type SearchIconsResult } from "../icons/search-icons-schemas";
import { searchIconsDeclarations } from "./declarations/search-icons.generated";
import { type CodeModeOperation } from "./operation";
import { requestTypes } from "./type-declarations";

const LOGO_RULE =
	"When the prompt names technologies, a sequence diagram awaits sketchi.searchIcons({ q }) for each in the same script and sets participant.icon to { slug }.";

export type SearchIconsOperation = CodeModeOperation<
	"lookup",
	"searchIcons",
	typeof SearchIconsRequest,
	SearchIconsResult,
	ArtifactStorage | BuildRuntimeEnvironment
>;

export const searchIconsOperation: SearchIconsOperation = {
	name: "searchIcons",
	kind: "lookup",
	docs: (offered) => ({
		index: {
			role: "helper",
			rank: 10,
			summary:
				"searchIcons({ q, limit? }) resolves to { icons: [{ slug, name, collection, match }] }: exact logo slugs for named technologies",
			executeSummary: `searchIcons({ q }) resolves to { icons: [{ slug, match }] }${offered.has("drawIcon") ? "; drawIcon draws a logo it lacks" : ""}`,
		},
		executeRules: offered.has("buildSequenceDiagram") ? [LOGO_RULE] : [],
		entries: [
			{
				order: 3,
				entry: {
					id: "searchIcons",
					kind: "operation",
					title: "searchIcons",
					// Logos are part of building flowcharts; the docs topic list is frozen.
					topic: offered.has("buildFlowchart") ? "buildFlowchart" : "searchIcons",
					keywords: ["icon", "icons", "logo", "logos", "brand", "slug", "search"],
					snippet: "Find exact logo slugs for nodes and sequence participants before building.",
					content: [
						"searchIcons({ q, limit? }) ranks the Sketchi logo catalog by exact slug, name prefix, alias, then substring. Aliases such as k8s and psql work.",
						'It returns { ok: true, query, icons: [{ slug, name, collection }] }. limit defaults to 10 and is capped at 25. Published community icons (collection "community", slug community/…) follow the curated marks.',
						'Use a returned slug as a SequenceDiagramSpec participant icon ({ icon: { slug: "docker" } }) or a CanvasSpec node icon ({ icon: { slug: "docker", size: 28 } }). A flowchart needs no lookup: logos: true draws the logo each node label names, and a node\'s icon takes a product name or a slug.',
						...(offered.has("drawIcon")
							? [
									"When no mark fits, const logo = await sketchi.drawIcon({ name, svg }) hand-draws one; pass logo in place of any icon (icon: logo in a flowchart, { ...logo, size } on a canvas node). It draws only in this diagram and is never published.",
								]
							: []),
						'Wordmarks answer only a query that asks for one ("Vercel wordmark") and draw only as a standalone canvas icon element, never inside a node.',
						"Search once per technology, then build. Do not invent slugs; a slug that searchIcons did not return is dropped with an unknown_icon warning.",
						"",
						requestTypes("searchIcons", searchIconsDeclarations),
					].join("\n"),
				},
			},
		],
	}),
	declarations: searchIconsDeclarations,
	request: SearchIconsRequest,
	run: (input) => buildResponse(searchIcons(input)),
};
