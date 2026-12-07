# Native timelines

Use `timeline` for release milestones, incident chronologies, roadmaps, phased plans, and company histories. For tasks with durations and dependencies, use `gantt` ([Gantt charts](gantt.md)).

```json
{"type":"timeline","spec":{"title":"Launch","today":"2026-03-10","events":[{"id":"build","label":"Build","date":"2026-02-16","end":"2026-05-29"},{"id":"beta","label":"Public beta","date":"2026-06-01","description":"Collect feedback from early users."},{"id":"ga","label":"General availability","date":"2026-08-04","kind":"milestone"}]}}
```

Pass this document to `sketchi create --json`, or its `spec` to `sketchi.buildTimeline({ spec, options: { artifactFormats: ["scene", "excalidraw", "png"] } })`. Public HTTP builds use `POST /api/v1/timelines/build`; generation accepts `type: "timeline"`. Studio exposes `build_timeline`.

## Contract

Every event needs a unique `id`, a `label`, and exactly one chronology field:

- `date` on every event, at the source's precision: `YYYY`, `YYYY-MM`, `YYYY-MM-DD`, or an instant `YYYY-MM-DDTHH:mm[:ss[.sss]]` with `Z` or an explicit `±HH:MM` offset. Zone-less instants are rejected as ambiguous.
- numeric `order` on every event when the source gives no dates. Do not mix modes or invent dates.

Optional fields:

- `end` turns a dated event into a phase. It is inclusive at its own precision, so `"date":"2026-09","end":"2026-09"` is all of September. Phases need dates and cannot be milestones.
- `kind: "milestone"` draws a diamond; `"event"` (the default) draws a dot.
- `lane` puts events on labeled tracks. When any event has a lane, every event needs one. Top-level `lanes` sets the track order (default: first chronological use); at most 6.
- `today` draws a Today marker at that date on a dated timeline. Nothing reads the clock, so output stays deterministic.
- `description` adds a short line under the label.

Events sort by the start of their period or by order; equal values keep input order. Builds return the chronological normalized spec. Empty input, invalid dates, duplicate ids, mixed modes, malformed spans or lanes, and more than 60 events are rejected with repair hints.
