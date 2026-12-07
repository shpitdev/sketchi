# diagram-scenarios

Maintained prompts, expected diagrams, and scenario evaluation for Sketchi generation work.

## Commands

```sh
pnpm nx test diagram-scenarios
pnpm nx typecheck diagram-scenarios
pnpm nx build diagram-scenarios
pnpm nx scenario diagram-scenarios -- --scenario pharma-batch-disposition --fixture --out .memory/pharma-batch.excalidraw
```

## CLI JSON contract

Build once, then invoke the CLI directly for subprocess use. The direct command
keeps Nx task output out of stdout:

```sh
pnpm nx build diagram-scenarios
node tools/scenarios/dist/cli.js --list
node tools/scenarios/dist/cli.js --scenario incident-escalation --input flowchart-execute.json
node tools/scenarios/dist/cli.js --scenario checkout-payment-sequence --input sequence-execute.json
```

`--list` prints a JSON array with `id`, `diagramType`, `title`, `description`,
`difficulty`, `tags`, and `prompt`. `prompt` is the exact `scenario.prompt` user
text, not the expanded generator prompt or expected diagram.

`--scenario <id> --input <file>` grades one saved JSON input, without network
calls. Every family's scenarios accept:

- Bare canonical diagram IR, including its `type`.
- A generation response envelope `{ title, intent, diagram }`.
- An MCP execute `structuredContent` payload
  `{ ok, result, logs, error?, artifactDelivery? }`.
- The payload's `result`, a bare build result
  `{ ok: true, status: "accepted", normalizedSpec, ... }`.
- A full MCP tool result `{ structuredContent: <execute payload>, ... }`.
- A failed MCP tool result `{ content: [{ type: "text", text: <error> }], isError: true }`.

For MCP inputs, the nested build must have `ok: true`, `status: "accepted"`,
and an object `normalizedSpec`. Execute success alone is insufficient. Failed
execution, an unaccepted build, or a missing spec produces `ok: false`, a
failing `mcp-build-accepted` check with a diagnostic message, and exit code 1.
Accepted builds add a passing `mcp-build-accepted` check and run the same
`evaluateScenarioDiagram` checks as diagram IR. Build acceptance does not
guarantee that the scenario passes.

The single-scenario stdout object retains `ok` and
`checks: [{ id, passed, message }]`, alongside its existing result metadata and
the scene's [editability metrics](#editability-metrics).
Exit code 0 means every gating check passed; 1 means evaluation failed; 2 means invalid
CLI usage. `--report-out <file>` saves the same JSON report.

MCP inputs grade the returned normalized diagram, including its logos and
sequence structure. This is not an exact stand-in for the model's original
spec: the MCP runtime can normalize slugs and drop unknown logos. Logo checks
therefore describe the retained normalized logos, not pre-normalization model
precision. The adapter does not add, move, or repair logos; use a generation
response envelope when pre-enforcement model-quality evidence is needed.

### Editability metrics

Each result with a delivered Excalidraw scene carries `metrics`: how the scene
holds up when a person drags its shapes in the editor. The scene runs through
Excalidraw 0.18.1's own restore, drag and binding code, with the canvas's
release step (`createRouteRelease`, drawing/excalidraw) after every pointer
move. `edit-session.ts` is that session. `excalidraw-editor.ts` loads
Excalidraw's editor module into plain Node with a linkedom DOM. The first touch
re-places every bound arrow before anything moves. Then each shape holding a
bound arrow is dragged from a freshly opened scene by one of seven offsets
(36-76px, one in seven 228px), one pointer move per 2px. A scene with more than
16 such shapes drags 16, spread evenly through it.

| Metric                   | Counts                                                                                       |
| ------------------------ | -------------------------------------------------------------------------------------------- |
| `editBoundRoutes`        | arrows bound to a shape at one end or both                                                   |
| `editDrags`              | shape drags run                                                                              |
| `editRouteMoves`         | routes the drags carried: each route bound to a shape that moved, per drag                   |
| `editFirstTouchMoves`    | routes the first touch moves off their drawing                                               |
| `editEndsInside`         | route moves that leave an end inside its shape's outline                                     |
| `editEndsOffEdge`        | route moves that leave an end farther out than its binding keeps it, or unbound              |
| `editRoutesThroughShape` | route moves that leave a straight, polyline or elbow route running through a shape it binds to |
| `editStrayRouteMoves`    | routes a drag moves although neither of their shapes moved                                   |
| `editReleasedRoutes`     | route moves the canvas released to Excalidraw's elbow routing                                |
| `editDragErrors`         | drags Excalidraw's elbow router threw on                                                     |

They are metrics, not checks: `ok` and the exit code ignore them. A scene with
no bound arrow (charts, Venn diagrams, journeys and the like) reports only
`editBoundRoutes: 0`. A scene the editor can't open or edit reports only
`editUnavailable`, the reason. The same scene always gives the same counts.
