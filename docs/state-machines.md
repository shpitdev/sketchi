# State machines

A state machine draws states and the transitions between them: an order's lifecycle, a player's modes, a connection that retries. It is a canonical family (`state-machine`), built with `sketchi.buildStateMachine`, Studio's `build_state_machine`, `POST /api/v1/state-machines/build`, `sketchi create`, or `generate --type state-machine`.

```json
{"type":"state-machine","spec":{"title":"Media player","initial":"stopped","states":[{"id":"stopped","label":"Stopped"},{"id":"active","label":"Active","initial":"playing"},{"id":"playing","label":"Playing","parent":"active"},{"id":"paused","label":"Paused","parent":"active"},{"id":"ejected","kind":"final"}],"transitions":[{"source":"stopped","target":"active","event":"play"},{"source":"playing","target":"paused","event":"pause"},{"source":"paused","target":"playing","event":"resume"},{"source":"playing","target":"playing","event":"seek","action":"jump"},{"source":"active","target":"stopped","event":"stop"},{"source":"stopped","target":"ejected","event":"eject","guard":"tray open"}]}}
```

## Contract

- `initial` names the top-level state the machine starts in. It draws as a filled dot.
- A state has a unique `id` (no `:`) and an optional `label`. Across all surfaces, an omitted regular-state label defaults to the id verbatim, like class and ER names: `waiting_for_payment` stays `waiting_for_payment`. An explicit blank label is invalid. `kind: "final"` ends the machine. Its omitted label also defaults to its id, drawn as a named state followed by a bullseye. Generic final ids stay anonymous bullseyes when all their words come from `end`, `ended`, `final`, `finish`, `finished`, `done`, `stop`, `stopped`, `exit`, `state`, `node`; case boundaries, underscores, hyphens, spaces and digits split the words (`endState`, `end2`, `__end__`). Real outcomes such as `Failed`, `Cancelled`, `Terminated` and `Delivered` keep their names. Explicit labels take precedence. `kind: "choice"` is a branch point drawn as a diamond whose outgoing transitions carry guards.
- States that name another state as `parent` form a composite, drawn as a frame around them. A composite's `initial` names the substate a transition into it enters, drawn as a dot inside the frame. Composites hold states, not other composites.
- A transition has `source`, `target` and optional `event`, `guard` and `action`, kept as separate fields and drawn as one label, `event [guard] / action`. It may return to its own state, and may leave or enter a composite. In Code Mode its `id` is optional.
- At most 30 states, 60 transitions and 6 composites. Every state must be reachable from `initial`, a final state has no outgoing transitions, a choice has two or more, each with its own guard (one may be `else`), and a transition into a composite needs the composite's `initial`. Each rejection carries a repair hint.
