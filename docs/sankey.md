# Native Sankey diagrams

Use `sankey` for weighted flows between stages: a budget from departments to services, website traffic from sources through landing pages to outcomes, a hiring funnel with its drop-offs, or energy from sources to end uses. Flows that loop back, and diagrams whose arrows carry no amounts, are flowcharts.

```json
{"type":"sankey","spec":{"title":"Cloud budget","unit":"$k","nodes":[{"id":"eng","label":"Engineering"},{"id":"data","label":"Data"},{"id":"compute","label":"Compute"},{"id":"storage","label":"Storage"}],"links":[{"source":"eng","target":"compute","value":310},{"source":"eng","target":"storage","value":45},{"source":"data","target":"compute","value":140},{"source":"data","target":"storage","value":4}]}}
```

Pass this document to `sketchi create --json`, or its `spec` to `sketchi.buildSankey({ spec, options: { artifactFormats: ["scene", "excalidraw", "png"] } })`. Public HTTP builds use `POST /api/v1/sankey-diagrams/build`; generation accepts `type: "sankey"`. Studio exposes `build_sankey`.

## Contract

- `nodes`: `[{ id, label, color? }]`. Ids hold no colon and are unique. `color` (`#rrggbb`) colors a node's bar and every band leaving it.
- `links`: `[{ source, target, value, label? }]`. `value` is the flow's amount and must be positive. One link per source and target pair; `label` names what the flow carries and is drawn above its value.
- `unit`: formatted as charts format it. Currency symbols lead (`$k` gives $310k), `%` and scale letters follow tightly, and a word (`visits`, `GWh`) follows a space. A word unit reads on node totals only, so flow values stay short beside them.

Flows run one way. A cycle (`cart → checkout → cart`), a self-link, a repeated pair, a value of zero or less (a zero flow is reported as zero, apart from a missing value), a blank label, an unknown or unlinked node, more than 40 nodes or 100 links, and more than 8 columns are rejected with repair hints. A node's inflow and outflow may differ, as a stage that keeps some of what reaches it does.

Totals keep every authored digit: a sum drops floating-point noise at the finest precision among its values (0.1 + 0.2 reads 0.3) and never rounds coarser, so a 1e-13 flow totals 1e-13.

Code Mode and generation also read `flows` or `edges` for links, `from`/`to` for source and target, `amount`, `weight` or `count` for value, nodes written as bare names or with `name` for label, links that name nodes by label (an exact node id always wins over a label that spells it), and links alone with no node list (each name becomes a node). A malformed list (`nodes: null`, an object or a name) is never replaced; it is rejected with the field named. An authored newline in a label is a line break. No field takes coordinates.
