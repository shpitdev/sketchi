import type { Html } from "effect/ui/html";

import {
	CLI_EXAMPLE_COMMAND,
	CLI_NODE_REQUIREMENT,
	CLI_NPM_INSTALL_COMMAND,
	CLI_NPM_URL,
} from "../lib/cli-package";
import { CommandBlock } from "./command-block";

export const CliBand = (h: Html.H<never>) =>
	h.section
		.class("sk-section")
		.id("cli")
		.children(
			h.div.class("sk-shell cli-band__inner").children(
				h.div.children(
					h.h2.class("sk-section__title cli-band__title").children("CLI"),
					h.p
						.class("cli-band__lead")
						.children(
							h.code.children("sketchi generate"),
							" writes a PNG and keeps the diagram’s .excalidraw file, so you can revise or export it later. Every command takes ",
							h.code.children("--output json"),
							".",
						),
					h.a
						.class("button button--outline button--xl cli-band__npm")
						.attr("href", CLI_NPM_URL)
						.children(
							h.img.attrs({ alt: "", height: "18", src: "/brand/npm.svg", width: "18" }),
							"View on npm",
						),
				),
				h.div
					.class("cli-band__commands")
					.children(
						CommandBlock(h, "npm install command", CLI_NPM_INSTALL_COMMAND),
						CommandBlock(h, "example command", CLI_EXAMPLE_COMMAND),
						h.p.class("cli-band__req").children(`Requires ${CLI_NODE_REQUIREMENT}.`),
					),
			),
		);
