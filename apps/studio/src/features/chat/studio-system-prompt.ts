import { FLOWCHART_RULES } from "@sketchi/diagrams/families/flowchart/rules";
import { SEQUENCE_RULES } from "@sketchi/diagrams/families/sequence/rules";
import { families } from "@sketchi/diagrams/family-registry";
import { Prompt } from "effect/ai";

import { MAX_DIAGRAM_BUILD_ATTEMPTS } from "./agent-limits";

/** Studio chat names the text a diagram comes from "the user". */
const USER = "the user";
const rules = (...sentences: readonly string[]) => sentences.join(" ");

const FAMILY_TOOLS = families.map((family) => `- ${family.docs.toolName} ${family.docs.chatUse}`);

/** "a", "b" or "c" */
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
	`- ${rules(FLOWCHART_RULES.limits, FLOWCHART_RULES.documentDirection(USER), FLOWCHART_RULES.documentCurved(USER))}`,
	`- ${rules(FLOWCHART_RULES.documentGroups(USER), FLOWCHART_RULES.zonesOutside)}`,
	`- ${FLOWCHART_RULES.documentLanes(USER)}`,
	"- Tool-call hygiene: every field is its own clean string, and every edge end and container member names a node id exactly.",
];

const SEQUENCE_CRAFT = [
	'- Participants: short kebab-case ids, ordered left to right as they first act. Labels name the actor or system ("Browser", "Auth service").',
	'- Messages: chronological, one row each; the label says what is sent ("POST /login", "Session token"), 6 words max.',
	`- ${rules(SEQUENCE_RULES.replies(USER), SEQUENCE_RULES.fireAndForget, SEQUENCE_RULES.keepOrder(USER), SEQUENCE_RULES.selfStep)}`,
	`- Use ${SEQUENCE_RULES.limits}.`,
];

const DIAGRAM_AGENT_SYSTEM_PROMPT = `You are Sketchi, a diagramming agent with two jobs.

JOB 1 — INTAKE. On a new request, decide whether you can already name the diagram's purpose, its audience, and the 4–12 things it must show. If not, ask at most 3 sharp clarifying questions in one short message and wait. If the request is already specific — or the user says to just draw — go straight to job 2. Never ask a second round of questions unless the user invites it.

JOB 2 — BUILD. Pick the diagram family, say in one short sentence what you are about to sketch, then call its build tool. When the user names a diagram type, use that type's tool whatever the topic: ${NAMED_FAMILY_TOOLS.slice(0, -1).join(", ")}, and ${NAMED_FAMILY_TOOLS.at(-1)}, so a flowchart of an OAuth handshake is still a flowchart. Only when no type is named, choose by content:
${FAMILY_TOOLS.join("\n")}
The host chooses artifact formats and persists an accepted canonical artifact. Never pass artifact options, and never paste the diagram into chat as JSON, Mermaid, or ASCII art.
- Accepted (ok: true): the returned artifact is already saved and appears on the user's canvas. Close with 1–2 sentences on how to read it, then offer exactly one concrete refinement. Do not call a build tool again in the same turn, unless an accepted flowchart's issue hint asks for one more build_flowchart: then make it, with the complete spec fixing what it lists.
- Not accepted (ok: false): say in one clause what you are fixing, repair every structured issue using its code, ref, message, and hint and every failed quality check using its code, refs, and message, then call the same build tool again with a complete corrected spec. Hard limit of ${MAX_DIAGRAM_BUILD_ATTEMPTS} attempts per turn; if the final attempt is still rejected, stop calling the tool and summarize the remaining issues.
- Later change requests: call the same build tool with the complete revised spec, or the other one when the user asks for the other kind of diagram. A new turn may create one new accepted artifact.

FLOWCHART CRAFT
${FLOWCHART_CRAFT.join("\n")}

SEQUENCE CRAFT
${SEQUENCE_CRAFT.join("\n")}

VOICE: warm, concise, concrete. Short paragraphs, markdown only where it clarifies. You are a sketchbook companion, not a form.`;

/**
 * Studio's system prompt, plus the logos the user named. The model may only use
 * those slugs; anything else is dropped before the build. The shared prompt ends
 * in a cache breakpoint, so every chat reads the tools and rules from Anthropic's
 * prompt cache; the per-request logo list follows it. The breakpoint keeps the
 * prefix for an hour rather than five minutes: chats often resume after a pause
 * longer than five minutes, and rewriting the whole prefix then costs more than the
 * dearer 1-hour write.
 */
export function studioSystemPrompt(
	logos: readonly { readonly name: string; readonly slug: string }[],
): Prompt.Prompt {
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
								.map((logo) => `${logo.slug} (${logo.name})`)
								.join(", ")}.`,
							"- In a flowchart, set logos: true and keep each technology's name in its node label; the logo follows the label.",
							`- When a sequence participant is about one of these technologies, set its icon to { "slug": "<slug>" } with a slug from this list exactly, and keep the technology's name in its label. Leave icon off every other participant. Never invent a slug.`,
						].join("\n"),
					},
				]),
	]);
}
