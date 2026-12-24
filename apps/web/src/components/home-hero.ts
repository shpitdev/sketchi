import type { Html } from "effect/ui/html";

import { AgentLogos, featuredAgents } from "./agent-logos";
import { HomeDiagram } from "./home-diagram/home-diagram";

const agentNames = new Intl.ListFormat("en", { type: "disjunction" }).format(
	featuredAgents.map(({ name }) => name),
);

export const HomeHero = (h: Html.H<never>, playground: string) =>
	h.section.class("sk-shell home-hero").children(
		h.div.class("home-hero__copy").children(
			h.h1.class("home-hero__title").children("Excalidraw diagrams from a description"),
			h.p
				.class("home-hero__lead")
				.children(
					"Describe a system or a process in a sentence. Sketchi draws it with each product’s logo, and every part stays editable.",
				),
			h.div.class("home-hero__actions").children(
				h.a
					.class("button button--brand button--xl")
					.attr("href", playground)
					.children("Open Playground"),
				h.a
					.class("button button--outline button--xl agent-action")
					.attrs({ href: "/agents", title: `Set up Sketchi in ${agentNames}` })
					.children(AgentLogos(h), "Add to your agent"),
			),
		),
		HomeDiagram(h),
	);
