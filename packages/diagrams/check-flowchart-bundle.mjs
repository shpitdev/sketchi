import { fileURLToPath } from "node:url";
import { build } from "vite";

const forbidden = [
	/\/packages\/diagrams\/(?:src|dist)\/families\/(?!(?:flowchart|orthogonal-routes)\/)[^/]+\//,
	/\/family-registry\.[cm]?[jt]s$/,
	/\/packages\/diagrams\/(?:src|dist)\/generate\//,
	/\/packages\/(?:diagram-generation|cloudflare)\//,
	/(?:^|\/)@sketchi\/(?:diagram-generation|cloudflare)(?:\/|$)/,
	/(?:^|\/)@effect\/ai-[^/]+/,
];

await build({
	configFile: false,
	build: {
		lib: {
			entry: fileURLToPath(import.meta.resolve("@sketchi/diagrams/flowchart")),
			formats: ["es"],
		},
		write: false,
		rolldownOptions: { external: /^effect(?:\/|$)/ },
	},
	plugins: [
		{
			name: "sketchi:check-flowchart-bundle",
			generateBundle() {
				const leaks = [...this.getModuleIds()].filter((id) =>
					forbidden.some((pattern) => pattern.test(id)),
				);
				if (leaks.length > 0) this.error(`./flowchart imports:\n${leaks.sort().join("\n")}`);
			},
		},
	],
});
