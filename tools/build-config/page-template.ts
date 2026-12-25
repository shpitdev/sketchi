import type { Plugin } from "vite";

const TEMPLATE_MODULE = "virtual:page-template";
const RESOLVED_TEMPLATE_MODULE = `\0${TEMPLATE_MODULE}`;

/**
 * Gives the Worker the built `page.html` as a string. The browser build runs first, so the
 * template names its hashed files. The HTML file itself is not published: the asset router would
 * serve it as an empty page ahead of the Worker.
 */
export function pageTemplatePlugin(templatePath: string): Plugin {
	let builtTemplate: string | undefined;
	return {
		name: "sketchi:page-template",
		enforce: "post",
		sharedDuringBuild: true,
		config: () => ({
			environments: { client: { build: { rolldownOptions: { input: templatePath } } } },
		}),
		async buildApp(builder) {
			const client = builder.environments["client"];
			if (client && !client.isBuilt) await builder.build(client);
		},
		generateBundle(_options, bundle) {
			if (this.environment.name !== "client") return;
			const page = bundle["page.html"];
			if (page?.type !== "asset") return this.error("The browser build wrote no page.html.");
			builtTemplate = String(page.source);
			delete bundle["page.html"];
		},
		resolveId: (id) => (id === TEMPLATE_MODULE ? RESOLVED_TEMPLATE_MODULE : undefined),
		async load(id) {
			if (id !== RESOLVED_TEMPLATE_MODULE) return;
			const template =
				this.environment.mode === "dev"
					? // `transformIndexHtml` would load the page's modules before Vite has prepared their
						// dependencies, and leave them pointing at files it then replaces.
						(await this.fs.readFile(templatePath, { encoding: "utf8" })).replace(
							"</head>",
							'<script type="module" src="/@vite/client"></script></head>',
						)
					: builtTemplate;
			if (template === undefined) return this.error("Build the browser files before the Worker.");
			return `export default ${JSON.stringify(template)};`;
		},
	};
}
