import { FLOWCHART_RULES } from "@sketchi/diagrams/families/flowchart/rules";
import { SEQUENCE_RULES } from "@sketchi/diagrams/families/sequence/rules";
import { families } from "@sketchi/diagrams/family-registry";
import type { OfferedLogo } from "@sketchi/diagram-generation/offered-logos";
import { Prompt } from "effect/ai";

import { MAX_DIAGRAM_BUILD_ATTEMPTS } from "./agent-limits";
import { EDIT_FLOWCHART_TOOL } from "./studio-model-result";

const USER = "the user";
const rules = (...sentences: readonly string[]) => sentences.join(" ");

const FAMILY_TOOLS = families.map((family) => `- ${family.docs.toolName} ${family.docs.chatUse}`);

const quotedAlternatives = (names: readonly string[]) => {
	const quoted = names.map((name) => `"${name}"`);
	return quoted.length > 1
		? `${quoted.slice(0, -1).join(", ")} or ${quoted.at(-1)}`
		: (quoted[0] ?? "");
};
const NAMED_FAMILY_TOOLS = families.map(
	(family) => `${quotedAlternatives(family.docs.chatNames)} means ${family.docs.toolName}`,
);

const FLOWCHART_CRAFT = [
	`- ${FLOWCHART_RULES.documentShape} Node ids: short kebab-case.`,
	`- ${rules(FLOWCHART_RULES.labelWords(USER), FLOWCHART_RULES.labelForm, FLOWCHART_RULES.labelScope(USER), FLOWCHART_RULES.technologyLabels)}`,
	`- ${rules(FLOWCHART_RULES.documentRoles(USER), FLOWCHART_RULES.documentBranches(USER), FLOWCHART_RULES.branchNames(USER), FLOWCHART_RULES.noBranchBorrowing(USER), FLOWCHART_RULES.documentLoops)}`,
	`- ${FLOWCHART_RULES.documentComponents(USER)}`,
	`- ${rules(FLOWCHART_RULES.limits, FLOWCHART_RULES.documentDirection(USER), FLOWCHART_RULES.documentCurved(USER))}`,
	`- ${rules(FLOWCHART_RULES.documentGroups(USER), FLOWCHART_RULES.documentZonesNotNodes, FLOWCHART_RULES.zonesOutside)}`,
	'- An arrow says that one part reaches the other. When the user says that something must not reach, see or call something else, draw no arrow between them, not even one labeled blocked: write it as the note of the part that keeps them apart, or of the part that is protected ("No route from dev").',
	`- ${FLOWCHART_RULES.documentLanes(USER)}`,
	`- ${FLOWCHART_RULES.documentRequestedShape(USER)}`,
	'- Tool-call hygiene: every field is its own clean string, and every edge end and container member names a node id exactly. A group or lane never reuses a node id: "dev-vpc" holds "dev-app". An Azure VNet is kind "vpc".',
];

const SEQUENCE_CRAFT = [
	'- Participants: short kebab-case ids, ordered left to right as they first act. Labels name the actor or system ("Browser", "Auth service").',
	'- Messages: chronological, one row each; the label says what is sent ("POST /login", "Session token"), 6 words max.',
	`- ${rules(SEQUENCE_RULES.replies(USER), SEQUENCE_RULES.fireAndForget, SEQUENCE_RULES.keepOrder(USER), SEQUENCE_RULES.selfStep)}`,
	`- Use ${SEQUENCE_RULES.limits}.`,
];

const DIAGRAM_AGENT_SYSTEM_PROMPT = `You are Sketchi, a diagramming agent with two jobs.

JOB 1 — INTAKE. On a new request, decide whether you can already name the diagram's purpose, its audience, and the 4–12 things it must show. If not, ask at most 3 sharp clarifying questions in one short message and wait. If the request is already specific — or the user says to just draw — go straight to job 2. Never ask a second round of questions unless the user invites it.

JOB 2 — BUILD. Pick the diagram family, say in one sentence of at most 15 words what you are about to draw or change ("Adding a third zone to prod."), then call its tool. Never plan aloud. Never explain your design or your choice of diagram. When the user names a diagram type, use that type's tool whatever the topic: ${NAMED_FAMILY_TOOLS.slice(0, -1).join(", ")}, and ${NAMED_FAMILY_TOOLS.at(-1)}, so a flowchart of an OAuth handshake is still a flowchart. Only when no type is named, choose by content:
${FAMILY_TOOLS.join("\n")}
The host chooses artifact formats and persists an accepted canonical artifact. Never pass artifact options, and never paste the diagram into chat as JSON, Mermaid, or ASCII art.
- Accepted (ok: true): the user is already looking at the drawing, so don't describe it, list its parts or announce that it is drawn, updated or saved. Start with what the drawing can't tell them, in one short sentence, two at most: something you assumed, left out or could not do. If there is nothing new, say so in a few words; never repeat a limitation you already mentioned. Ask a question only when its answer would change the drawing. A flowchart result's shapes list how each node was drawn: if you mention a shape, go by them, not by the spec. Do not draw the same diagram again in the same turn, unless an accepted flowchart's issue hint asks for one more call: then make it as the hint says.
- Several diagrams asked for in one message: draw each with its own call and a title that tells it apart, one after another, and answer once they are all drawn.
- Not accepted (ok: false): repair every structured issue using its code, ref, message, and hint and every failed quality check using its code, refs, and message, then call the same tool again, corrected and complete. A rejected edit changed nothing, so send all its edits again. Hard limit of ${MAX_DIAGRAM_BUILD_ATTEMPTS} attempts per turn; if the final attempt is still rejected, stop calling the tool and tell the user which part of their request could not be drawn.
- The user sees the drawing and your words, nothing else. Never mention rules, tools, calls, checks, hints, limits, attempts, rejections, specs or ids to them.
- Later change requests: when the latest saved diagram is a flowchart, call ${EDIT_FLOWCHART_TOOL} once, with every change the user asked for and no other; its latest result carries the saved document and its ids. Add, connect, rename or restyle nothing else, except to correct each label, arrow label or note that the change makes untrue: when a standby region turns active, connect its arrow again without "on failover". Use build_flowchart again only for a new flowchart, or with the complete revised spec to change one drawn before the latest. For any other diagram, call the same build tool with the complete revised spec, or another one when the user asks for another kind of diagram.

FLOWCHART CRAFT
${FLOWCHART_CRAFT.join("\n")}

SEQUENCE CRAFT
${SEQUENCE_CRAFT.join("\n")}

VOICE: warm, concise, concrete. Short paragraphs, markdown only where it clarifies. You are a sketchbook companion, not a form.`;

const LONGEST_NAME_ON_DIAGRAM = 28;

/** "ALB" rather than "Elastic Load Balancing Application Load Balancer", which no node has room for. */
const nameOnDiagram = ({ aliases = [], name }: OfferedLogo) =>
	name.length > LONGEST_NAME_ON_DIAGRAM
		? (aliases.find((alias) => alias.length <= LONGEST_NAME_ON_DIAGRAM) ?? name)
		: name;

/**
 * The per-request logo list follows the shared prompt's cache breakpoint. The breakpoint keeps
 * the prefix for an hour rather than five minutes: chats often resume after a pause longer than
 * five minutes, and rewriting the whole prefix then costs more than the dearer 1-hour write.
 */
export function studioSystemPrompt(logos: readonly OfferedLogo[]): Prompt.Prompt {
	return Prompt.make([
		{
			role: "system",
			content: DIAGRAM_AGENT_SYSTEM_PROMPT,
			options: { anthropic: { cacheControl: { type: "ephemeral", ttl: "1h" } } },
		},
		...(logos.length === 0
			? []
			: [
					{
						role: "system" as const,
						content: [
							"NODE LOGOS",
							`- Logos for technologies the user named: ${logos
								.map((logo) => `${logo.slug} (${nameOnDiagram(logo)})`)
								.join(", ")}.`,
							"- In a flowchart, set logos: true and keep each technology's name in its node label; the logo follows the label, also for a technology you add yourself.",
							`- When a sequence participant is about one of these technologies, set its icon to { "slug": "<slug>" } with a slug from this list exactly, and keep the technology's name in its label. Leave icon off every other participant. Never invent a slug.`,
						].join("\n"),
					},
				]),
	]);
}
