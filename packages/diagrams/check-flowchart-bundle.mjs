import { Buffer } from "node:buffer";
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
const entries = ["@sketchi/diagrams/flowchart", "@sketchi/diagrams/code-mode"];

// Effect is bundled so the host below runs from memory against one copy of it.
const [bundle] = await build({
	configFile: false,
	logLevel: "warn",
	resolve: {
		alias: Object.fromEntries(
			entries.map((entry) => [entry, fileURLToPath(import.meta.resolve(entry))]),
		),
	},
	build: {
		lib: {
			entry: fileURLToPath(new URL("./flowchart-only-host.mjs", import.meta.url)),
			formats: ["es"],
		},
		write: false,
		minify: false,
	},
	plugins: [
		{
			name: "sketchi:check-flowchart-bundle",
			generateBundle() {
				const leaks = [...this.getModuleIds()].filter((id) =>
					forbidden.some((pattern) => pattern.test(id)),
				);
				if (leaks.length > 0)
					this.error(`A flowchart-only host imports:\n${leaks.sort().join("\n")}`);
			},
		},
	],
});

function check(holds, message) {
	if (!holds) throw new Error(message);
}

const { client, description } = await import(
	`data:text/javascript;base64,${Buffer.from(bundle.output[0].code).toString("base64")}`
);

const offered = ["buildFlowchart", "editFlowchart", "getArtifact"];
const others =
	/\b(?:build(?!Flowchart\b|Id\b)[A-Z]\w*|createCanvas|applyDiagramPatch|searchIcons|drawIcon|patchOperations)\b/g;
const named = [...new Set(JSON.stringify(description).match(others))];
check(named.length === 0, `A flowchart-only description names ${named.join(", ")}.`);
for (const operation of offered) {
	check(
		description.types.includes(`  ${operation}(input: `),
		`The flowchart-only types do not declare ${operation}.`,
	);
}

const run = client.scriptRun();
const built = await run.sketchi.buildFlowchart({
	spec: { title: "Order", nodes: { cart: "Cart", pay: "Pay" }, edges: [["cart", "pay"]] },
});
const edited = await run.sketchi.editFlowchart({
	artifactId: built.artifact?.artifactId,
	edits: [{ op: "insert", node: { ship: "Ship" }, between: ["cart", "pay"] }],
});
const document = await run.sketchi.getArtifact({
	artifactId: edited.artifact?.artifactId,
	format: "document",
});
const builds = run.builds();
await client.dispose();
check(
	built.ok && edited.ok && document.ok,
	`A flowchart-only client failed: ${JSON.stringify({ built, edited, document })}`,
);
check(
	builds.length === 2 &&
		builds.every((receipt, index) => receipt.ok && receipt.index === index) &&
		builds[1].artifact.provenance.sourceArtifactId === built.artifact.artifactId,
	`The receipts do not list the build and its edit: ${JSON.stringify(builds)}`,
);
