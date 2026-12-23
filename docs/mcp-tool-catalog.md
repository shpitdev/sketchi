# Sketchi Code Mode API

Agents build diagrams through one MCP server, `sketchi-code-mode`, at
`https://playground.sketchi.app/mcp` (Streamable HTTP, no account or key). The
server describes its own contract, so this page says where that contract lives
rather than repeating it.

Icons also serves a read-only MCP server at `https://icons.sketchi.app/mcp` with
`search_icons` and `get_icon`.

## Tools

| Tool      | What it does                                                                                                                                  |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `execute` | Runs one async JavaScript arrow function against the typed `sketchi` client and returns its result, with `artifactDelivery` for an accepted artifact. |
| `docs`    | Returns one topic: a builder or helper (`buildGantt`, `editFlowchart`), or `overview`, `examples`, `issues`, `patchOperations`.               |
| `search`  | Finds documentation entries by keyword.                                                                                                       |

The `execute` description lists every builder and helper, and its `code`
parameter carries each builder's spec and rules, so most first builds need no
`docs` call. Only `createCanvas` asks for its topic first.

## Where the contract lives

`@sketchi/diagrams/code-mode` holds the contract, so another host can offer Code
Mode with a sandbox of its own. Studio's MCP runs on the same contract.

- `packages/diagrams/src/code-mode/`: one descriptor per operation, each with
  its docs, its declarations and the Effect that runs it. `describeCodeMode({
  operations })` composes the tool descriptions, docs topics and search entries
  for exactly those operations. `sketchiClient({ operations, services })` exposes
  only the supplied operations as typed Promise methods. Call
  `client.buildFlowchart({ spec })` in app code; a sandbox host calls
  `client.scriptRun()` to get its `sketchi` methods and per-script build receipts.
  Call `client.dispose()` when done. A family's drawing rules come from
  `packages/diagrams/src/families/<name>/rules.ts`, which the generate prompt
  reads too.
- `packages/diagrams/src/code-mode/declarations/*.generated.ts`: TypeScript
  declarations for each operation's request and result, generated from the
  package schemas. A test fails when one falls out of date; `vitest run -u` on
  `generated-declarations.test.ts` rewrites them.
- `apps/studio/src/features/mcp/`: Studio's sandbox, usage metering and PNG
  budget, and `drawIcon`, the one operation Studio adds.

## Results

A build or edit resolves to `{ ok: true, artifact, … }` or to
`{ ok: false, status, issues: [{ code, message, hint }] }`. Each issue's `hint`
says how to fix the spec; `docs({ topic: "issues" })` lists every code,
including the size limits. An accepted build stores scene, Excalidraw and PNG
artifacts, which `getArtifact` reads and
`https://playground.sketchi.app/api/v1/artifacts/<artifactId>?format=excalidraw&raw=true`
serves (`format=png` or `scene` for the others). `execute` adds
`finalResponseText`, the text an agent should give as its answer, or
`coverageNotice` when a flowchart misses something its request states. Both come
before `result`, `logs` and `builds`, which can be long.

A flowchart changes through `editFlowchart`, which stores a new artifact; any
other diagram through `applyDiagramPatch`. The same builders, `editFlowchart`,
patches, canvases and generation are also HTTP endpoints under
`https://playground.sketchi.app/api/v1/`, such as `flowcharts/build`.
