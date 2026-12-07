# Native Gantt charts

Use `gantt` for a plan read at a glance: phases or workstreams as bars on a time axis, with optional milestones and phase headers. A launch plan of dated phases is a Gantt chart; a roadmap or a chronology of events is a [timeline](timelines.md). Dependencies draw only when the plan states them. It is not a project-management tool: resource loading, critical-path analysis and working-day calendars are out of scope.

```json
{"type":"gantt","spec":{"title":"Release plan","tasks":[{"id":"design","label":"Design","start":"2026-03-02","end":"2026-03-06","phase":"Build"},{"id":"api","label":"API","start":"2026-03-09","duration":10,"phase":"Build","dependsOn":["design"],"progress":40},{"id":"release","label":"Release","start":"2026-03-30","milestone":true,"phase":"Launch","dependsOn":["api"]}]}}
```

Pass this document to `sketchi create --json`, or its `spec` to `sketchi.buildGantt({ spec, options: { artifactFormats: ["scene", "excalidraw", "png"] } })`. Public HTTP builds use `POST /api/v1/gantts/build`; generation accepts `type: "gantt"`. Studio exposes `build_gantt`.

## Contract

Every task needs a unique `id`, a `label` and a `start` day (`YYYY-MM-DD`), plus exactly one of:

- `end`: the last day, inclusive. `"start":"2026-03-02","end":"2026-03-06"` is five days.
- `duration`: whole calendar days counting `start`, so `"duration":5` ends on `start` + 4. Pass a stated duration as `duration` rather than computing `end`.
- `milestone: true` (or `duration: 0`): a single day, drawn as a diamond. It takes no `end` other than its own day.

Optional fields:

- `dependsOn`: ids of the tasks that must finish before this one starts (finish-to-start). Generation sets it only where the request says a task waits for another (an after column, "after X", "once X is done"), never from date order alone.
- `phase`: the header a task sits under. When any task has a phase, every task needs one. Top-level `phases` sets their order (default: first use); at most 12.
- `progress`: percent complete, 0–100, on tasks but not milestones.
- `today`: draws a Today line on that day. Nothing reads the clock, so output stays deterministic.

Unknown or self dependencies, dependency cycles, an `end` before `start`, both or neither of `end` and `duration`, fractional durations, unparseable dates, partial phases, more than 60 tasks or 120 dependencies, and plans spanning more than a century (36,525 days, Today included) are rejected with repair hints. No field takes coordinates. A task that starts before a predecessor finishes still builds, with a `gantt_schedule_conflict` warning that names the predecessor's last day, so computed dates can be checked against the prompt.
