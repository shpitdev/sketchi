import { Buffer } from "node:buffer";
import { stat } from "node:fs/promises";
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
const everyOperationEntry = fileURLToPath(
	import.meta.resolve("@sketchi/diagrams/code-mode/every-operation"),
);

// Effect is bundled so the module runs from memory against one copy of it.
async function bundled(entry, plugins) {
	const [bundle] = await build({
		configFile: false,
		logLevel: "warn",
		resolve: {
			alias: Object.fromEntries(
				entries.map((entry) => [entry, fileURLToPath(import.meta.resolve(entry))]),
			),
		},
		build: { lib: { entry, formats: ["es"] }, write: false, minify: false },
		plugins,
	});
	return import(
		`data:text/javascript;base64,${Buffer.from(bundle.output[0].code).toString("base64")}`
	);
}

function check(holds, message) {
	if (!holds) throw new Error(message);
}

const hostDeclaration = new URL(
	"../../.memory/flowchart-host/flowchart-only-host.d.ts",
	import.meta.url,
);
const { size } = await stat(hostDeclaration);
check(size < 2048, `The typed host declaration expands the full or subset client (${size} bytes).`);

const { buildOrder, client, describeCodeMode, flowchartOperations, readFlowchartEdits } =
	await bundled(fileURLToPath(new URL("./flowchart-only-host.ts", import.meta.url)), [
		{
			name: "sketchi:check-flowchart-bundle",
			generateBundle() {
				const leaks = [...this.getModuleIds()].filter((id) =>
					forbidden.some((pattern) => pattern.test(id)),
				);
				if (leaks.length > 0) this.error(`A flowchart-only host imports:\n${leaks.join("\n")}`);
			},
		},
	]);
const { everyOperation } = await bundled(everyOperationEntry, []);

// drawIcon is Studio's own operation, which no host here offers; patchOperations is a docs topic.
const operationNames =
	/\b(?:build(?!Id\b)[A-Z]\w*|editFlowchart|createCanvas|getArtifact|applyDiagramPatch|searchIcons|drawIcon|patchOperations)\b/g;
function checkDescribesOnly(operations) {
	const offered = operations.map((operation) => operation.name);
	const description = describeCodeMode({ operations });
	const lacked = [...new Set(JSON.stringify(description).match(operationNames))].filter(
		(name) => !offered.includes(name === "patchOperations" ? "applyDiagramPatch" : name),
	);
	check(
		lacked.length === 0,
		`A host offering ${offered.join(", ")} is told of ${lacked.join(", ")}.`,
	);
	for (const operation of offered) {
		check(
			description.types.includes(`  ${operation}(input: `),
			`The types of a host offering ${offered.join(", ")} do not declare ${operation}.`,
		);
	}
}
for (const operation of everyOperation) {
	checkDescribesOnly([operation]);
	checkDescribesOnly(everyOperation.filter((other) => other !== operation));
}
checkDescribesOnly(flowchartOperations);
checkDescribesOnly(flowchartOperations.filter((operation) => operation.name !== "editFlowchart"));

const spec = { title: "Order", nodes: { cart: "Cart", pay: "Pay" }, edges: [["cart", "pay"]] };
const direct = await buildOrder();
check(direct.ok, `A direct flowchart call could not build: ${JSON.stringify(direct)}`);
const run = client.scriptRun();
const built = await run.sketchi.buildFlowchart({ spec });
check(built.ok, `A flowchart-only client could not build: ${JSON.stringify(built)}`);
const { artifactId } = built.artifact;
const stored = await run.sketchi.getArtifact({ artifactId, format: "document" });
const canvas = await run.sketchi.getArtifact({ artifactId, format: "excalidraw", inline: true });
check(stored.ok && canvas.ok, "The flowchart-only client could not read the stored artifacts.");
const payLabel = "Pay for order";
const { edits } = readFlowchartEdits(stored.inline, {
	...canvas.inline,
	elements: canvas.inline.elements.map((element) =>
		element.id === "label:pay" ? { ...element, originalText: payLabel, text: payLabel } : element,
	),
});
const edited = await run.sketchi.editFlowchart({ artifactId, edits });
const document = await run.sketchi.getArtifact({
	artifactId: edited.artifact?.artifactId,
	format: "document",
});
const builds = run.builds();

const timedOut = new AbortController();
timedOut.abort();
const late = client.scriptRun({ signal: timedOut.signal });
const builtLate = await late.sketchi.buildFlowchart({ spec }).then(
	() => true,
	() => false,
);
await client.dispose();
check(
	!builtLate && late.builds().length === 0,
	"A script whose signal is aborted still builds a flowchart.",
);
check(
	edited.ok && document.ok && document.inline.spec.nodes.pay === payLabel,
	`A flowchart-only client did not keep the canvas edit: ${JSON.stringify({ edited, document })}`,
);
check(
	builds.length === 2 &&
		builds.every((receipt, index) => receipt.ok && receipt.index === index) &&
		builds[1].artifact.provenance.sourceArtifactId === built.artifact.artifactId,
	`The receipts do not list the build and its edit: ${JSON.stringify(builds)}`,
);
