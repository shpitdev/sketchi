# Native charts

Use `chart` for bar, line and pie charts of numbers across categories: revenue by quarter, tickets by channel, latency over a week, market share. Dashboards, scatter plots, dual axes and maps are out of scope.

```json
{"type":"chart","spec":{"title":"Quarterly revenue","kind":"bar","categories":["Q1","Q2","Q3","Q4"],"series":[{"name":"2025","values":[42,51,47,63]},{"name":"2026","values":[48,57,61,72]}],"unit":"$M","categoryAxisTitle":"Quarter","valueAxisTitle":"Revenue"}}
```

Pass this document to `sketchi create --json`, or its `spec` to `sketchi.buildChart({ spec, options: { artifactFormats: ["scene", "excalidraw", "png"] } })`. Public HTTP builds use `POST /api/v1/charts/build`; generation accepts `type: "chart"`. Studio exposes `build_chart`.

## Contract

- `kind`: `bar` compares categories, `line` shows change across ordered categories, `pie` splits one whole.
- `categories`: the x-axis labels, or the pie's slice names, in display order. Each is unique.
- `series`: `[{ name?, values }]`, one value per category in category order. Every series needs a distinct `name` when there are several; the legend shows it.
- `unit`: shown on ticks and value labels. Currency symbols lead (`$` gives $12 and `$M` gives $12M); `%`, `°` and the scale letters k, M, B and T follow tightly; other units follow a space (`12 ms`).
- `categoryAxisTitle` and `valueAxisTitle` name the axes of bars and lines.
- `stacked: true` stacks a bar chart's series within each category; positive and negative segments stack apart from zero.
- `orientation` forces `vertical` or `horizontal` bars. Without it, bars turn horizontal when their category names cannot fit under columns in two lines.
- `donut: true` draws a pie as a ring.

A pie has exactly one series of non-negative values, at least one of them positive, and at most 8 slices. Bars and lines allow negative values, up to 40 categories, 6 series and 120 values. Options that do not apply to a kind (stacked lines, donut bars, a pie's axis titles), mismatched series lengths, repeated categories and missing series names are rejected with repair hints. No field takes coordinates.
