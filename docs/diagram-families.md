# Diagram families

Sketchi supports a fixed set of canonical diagram families: flowchart, mindmap,
sequence, timeline, chart, state-machine, gantt, er, class, org-chart, venn, journey, sankey, wireframe, and quadrant. `families` in `packages/diagrams/src/family-registry.ts` is the
registry of advertised families; `DIAGRAM_TYPES` derives from it. Each supported family has a complete document-to-export
path. Swimlanes and architecture diagrams are
flowchart features. A prompt for anything else generates the closest family, and
a request whose `type` names no family is invalid input.

Each [family](../packages/diagrams/src/families/) owns its document, layout and build.

| Stage | Where | Guard |
| --- | --- | --- |
| family folder | `packages/diagrams/src/families/<name>/`: `document.ts` (Effect Schema contract and semantic validation; flowchart keeps its canonical diagram in `diagram.ts` and its authored document in `document.ts`), `build.ts` (the `defineBuild` operation: shorthand, normalize, check, render, counts), `docs.ts`, `rules.ts`, and layout, rendering, readout and fixtures as the family needs them. Follow the shared Effect diagnostic policy. | compile, fuzz suite, generated-response pipeline |
| registry | A descriptor in `families` (`packages/diagrams/src/family-registry.ts`) with the operation, HTTP path, build, fixture, docs, the labels its Studio tool call names, any canvas roles, and any request coverage checks (`families/<name>/coverage.ts`, dispatched by `generate/check-coverage.ts` after the quoted-text check every family shares); its label is the docs' `choice.label`. `DIAGRAM_TYPES`, `CanonicalDiagramSchema`, `renderDiagram`, document conversion, HTTP statuses and Studio's tool results derive from it, and hosts run a build with `buildFamily(family)`. | compile, offline-build pipeline |
| family docs | `families/<name>/docs.ts`: the CLI wizard choice, the MCP catalog entry and examples, and the Studio chat tool name, description, noun, the names users call the family by and when the chat agent uses it. MCP docs, the CLI wizard (`GENERATION_TYPE_OPTIONS` in `apps/cli/src/generation-types.ts`) and Studio chat tools loop over it. | compile, MCP tool list |
| family fuzz suite | `families/<name>/tests/<name>-fuzz.test.ts`; flowchart and state-machine fuzz live in `graph/tests/routing*-fuzz.test.ts` (see the Tests section of `AGENTS.md`). `test-<name>` runs a sample; families with larger fuzz runs have separate targets in `packages/diagrams/project.json`. Timeline fuzz runs in `test-timeline`. | the family's fuzz suite |
| Excalidraw conversion | `packages/drawing`. Any new renderer role must convert and validate (`src/scene/schema.ts`). | offline-build pipeline |
| generation prompt | The family's entries in `IR_INSTRUCTIONS` and `FAMILY_EXAMPLES` (`packages/diagrams/src/generate/generation-prompt.ts`) and in `FAMILY_OPTIONS` (`family-narrowing-questions.ts`). | compile, generate tests; generated quality in Frontierclimb |
| generation output parsing | `generate/candidates.ts` parses a generated diagram with the family's shorthand and canonical checks. Add an `overrides` entry only for generation-specific repair. Diagnostics should carry repair hints. | compile, generated-response pipeline |
| CLI | `sketchi create`, `generate --type` and the offline builder read the registry. Add a changeset for `@sketchi/cli`. | offline-build pipeline, CLI behavior tests |
| generate API request | `POST /api/v1/generate` decodes `GenerateRequest` (`packages/diagrams/src/generate/generate-schemas.ts`), whose `type` is any of `DIAGRAM_TYPES`, in `apps/studio/src/features/generate/api.server.ts`. | request schema |
| maintained scenarios | `tools/scenarios`: scenarios with checks scored on the model's own diagram, registered in `diagramScenarios`. | grader calibration and Frontierclimb |
| Gallery story | `tools/storybook/families/<name>.stories.tsx`. | Local visual review with `pnpm storybook` |

The [offline CLI test](../apps/cli/tests/cli.test.ts) creates diagrams from JSON
and exports a valid Excalidraw file. The [Studio generate API test](../apps/studio/src/features/generate/tests/api.server.test.ts)
feeds a model reply per family through HTTP and decodes the returned document,
scene, and Excalidraw file as the CLI would. Frontierclimb owns the graded model
quality checks. Run the affected family's full fuzz target when changing its
implementation.

Groups (labeled regions around related steps) are a flowchart feature, not a
family; see `docs/flowchart-groups.md`. So are nested architecture zones and
infrastructure shapes (database, queue, document); see `docs/flowchart-zones.md`.
So are swimlanes (one band per actor); see `docs/flowchart-lanes.md`. State machines reuse them for composite
states; see `docs/state-machines.md`. ER diagrams place their own tables and
route on the graph router with pinned row ends; see `docs/er-diagrams.md`.
How a flowchart avoids crossing lines is in `docs/flowchart-crossings.md`.
Curved lines are in `docs/flowchart-curved-lines.md`.
Class diagrams place their boxes in rows, superclasses above, and route the
same way with a port for every end; see `docs/class-diagrams.md`. Org charts
place their own tree, a bus from each manager to their reports, and route only
their dotted lines; see `docs/org-charts.md`. Venn diagrams have their own
contract of sets and regions and size their circles until each region's text
fits; see `docs/venn-diagrams.md`. Journey maps lay out stages as columns
with an emotion curve and draw no connectors; see `docs/journey-maps.md`.
Sankey diagrams are not nodes and edges: they place weighted bands between
columns of bars, and label every total and flow;
see `docs/sankey.md`. Wireframes are no graph at all: screens of nested
components the renderer boxes like flex layout; see `docs/wireframes.md`.
Quadrant charts place every dot at its scores and every label clear of the
rest; see `docs/quadrant-charts.md`. Mindmaps radiate from their central topic; see
`docs/mindmaps.md`.

Surfaces that offer a family to people also need updating: the playground
generate API (`apps/studio/src/features/generate/api.server.ts`), Studio
chat build tools (`apps/studio/src/features/chat/`), and both `llms.txt` files
(`apps/web/public/llms.txt` and `apps/studio/public/llms.txt`). Add
optional `icon` support through the shared `DiagramIconRef` when a family's
elements represent named technologies.

Verify with `pnpm ci:local --no-signoff` (includes the affected family and shared
test targets, tools, and typechecks). The [diagram family gallery](../tools/storybook/gallery/README.md)
is optional and runs separately from the gate.
