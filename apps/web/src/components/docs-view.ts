import type { View } from "effect/ui";
import type { Html } from "effect/ui/html";

import {
	CLI_INSTALL_COMMAND,
	CLI_NODE_REQUIREMENT,
	CLI_NPM_INSTALL_COMMAND,
	CLI_NPM_URL,
	REPO_URL,
} from "../lib/cli-package";
import { CommandBlock } from "./command-block";

type H = Html.H<never>;
type Words = View.Children<never, never>;

const Section = (h: H, id: string, title: string) =>
	h.section.class("docs-section").id(id).children(h.h2.children(title));

const Lane = (
	h: H,
	user: "human" | "agent" | "cli",
	title: string,
	steps: readonly Words[],
	afterwards: Words,
) =>
	h.div
		.class(`docs-lane docs-lane--${user}`)
		.children(
			h.h3.class("docs-lane__tag").children(title),
			h.ol.class("docs-lane__steps").children(steps.map((step) => h.li.children(step))),
			h.p.class("docs-lane__state").children(afterwards),
		);

const Definitions = (h: H, rows: readonly (readonly [term: Words, meaning: Words])[]) =>
	h.dl
		.class("docs-defs")
		.children(
			rows.map(([term, meaning]) =>
				h.div.class("docs-defs__row").children(h.dt.children(term), h.dd.children(meaning)),
			),
		);

export const DocsView = (h: H, playground: string) => {
	const Code = (text: string) => h.code.children(text);
	const Link = (href: string, text: string) => h.a.attr("href", href).children(text);
	const Commands = (...names: readonly string[]) =>
		names.flatMap((name, index) => (index === 0 ? [Code(name)] : [", ", Code(name)]));

	const how = Section(h, "how", "Three ways to use it").children(
		h.div
			.class("docs-lanes")
			.children(
				Lane(
					h,
					"human",
					"Playground",
					[
						["Describe a diagram in the browser."],
						["Edit it on the canvas."],
						["Export PNG or Excalidraw."],
					],
					["Kept as an unlisted link tied to your browser. Export anything you want to keep."],
				),
				Lane(
					h,
					"agent",
					"Coding agent",
					[
						["Ask your agent for a diagram."],
						["It calls Sketchi over MCP."],
						["It returns a hosted Excalidraw and PNG link."],
					],
					["Set up on the ", Link("/agents", "agents page"), "."],
				),
				Lane(
					h,
					"cli",
					"CLI",
					[
						["Run ", Code('sketchi generate --prompt "…"'), "."],
						["Sketchi validates the diagram and keeps a record."],
						["The PNG is written to the current directory."],
					],
					["Records live in ", Code("~/.sketchi/diagrams"), "."],
				),
			),
		h.p.children(
			"Example: ",
			Link(`${playground}/examples/how-it-works`, "a read-only diagram you can pan and zoom"),
			".",
		),
	);

	const cli = Section(h, "cli", "CLI").children(
		h.p.children(Link(CLI_NPM_URL, "sketchi on npm"), `. Requires ${CLI_NODE_REQUIREMENT}.`),
		CommandBlock(h, "npm install command", CLI_NPM_INSTALL_COMMAND),
		h.p
			.class("docs-install-alt")
			.children("Or use the install script, which also sets up shell completions:"),
		CommandBlock(h, "install script", CLI_INSTALL_COMMAND),
		h.h3.class("docs-h3").children("Commands"),
		Definitions(h, [
			[
				Commands("generate"),
				["Turn a prompt into a validated diagram and write its PNG. No account or key."],
			],
			[
				Commands("create", "edit", "patch"),
				["Write or revise a diagram from JSON, or apply style and layout operations. Offline."],
			],
			[
				Commands("show", "list", "restore"),
				["Inspect a record, list records, or restore an earlier revision. Offline."],
			],
			[Commands("export"), ["Write PNG or Excalidraw. Offline."]],
			[
				Commands("share", "pull"),
				[
					"Publish an encrypted excalidraw.com link, then pull edits made there back into the record. Anyone with the full link can open it, and Sketchi cannot revoke it.",
				],
			],
		]),
		h.p.children(
			"For scripts and agents, every command takes ",
			Code("--output json"),
			". ",
			Code("create"),
			", ",
			Code("edit"),
			" and ",
			Code("patch"),
			" read JSON from ",
			Code("--json"),
			" or ",
			Code("--file"),
			", and ",
			Code("--dest -"),
			" writes the artifact to stdout. ",
			Code("sketchi docs"),
			" prints the full contracts.",
		),
	);

	const diagramTypes = Section(h, "diagram-types", "Diagram types").children(
		h.p.children(
			"Flowchart, mindmap, sequence, timeline, chart, state machine, Gantt, ER, class, org chart, Venn, journey map, Sankey, wireframe and quadrant chart.",
		),
	);

	const faq = Section(h, "faq", "FAQ").children(
		Definitions(h, [
			[["Do I need an account?"], ["No."]],
			[
				["Where are my diagrams saved?"],
				[
					"The playground keeps them as unlisted links tied to your browser. Agents get unlisted hosted links. The CLI saves them on your machine.",
				],
			],
			[["Can I edit the result?"], ["Yes. Every shape, arrow and label is editable."]],
			[
				["Is it open source?"],
				["Yes, MIT-licensed: ", Link(REPO_URL, REPO_URL.replace("https://", "")), "."],
			],
		]),
	);

	return h.div.class("sk-shell docs-view").children(
		h.nav
			.class("docs-nav")
			.attr("aria-label", "Docs sections")
			.children(
				h.ul
					.class("docs-nav__list")
					.children(
						h.li.children(Link("#how", "How it works")),
						h.li.children(Link("#cli", "CLI")),
						h.li.children(Link("#diagram-types", "Diagram types")),
						h.li.children(Link("#faq", "FAQ")),
					),
			),
		h.article
			.class("docs-article")
			.children(
				h.h1.class("sk-section__title").children("How Sketchi works"),
				h.p
					.class("docs-article__intro")
					.children(
						"Describe a diagram and Sketchi draws it as an editable Excalidraw scene. Use it in the playground, your coding agent, or the CLI.",
					),
				how,
				cli,
				diagramTypes,
				faq,
			),
	);
};
