# Journey maps

A user journey map draws what a persona does and how each step feels: stages as columns across the top, a card for each step under its stage, an emotion curve through a face per step at its sentiment score, and the pain points and opportunities found in each stage. It is a canonical family (`journey`), built with `sketchi.buildJourneyMap`, Studio's `build_journey_map`, `POST /api/v1/journey-maps/build`, `sketchi create`, or `generate --type journey`.

```json
{"type":"journey","spec":{"title":"Online purchase","persona":"Maya, a first-time buyer","stages":[{"name":"Discover","steps":[{"label":"Sees an ad","score":4,"touchpoint":"Instagram"}]},{"name":"Buy","steps":[{"label":"Creates an account","score":2,"touchpoint":"Website"},{"label":"Pays by card","score":3,"touchpoint":"Website"}],"painPoints":["Forced account creation"],"opportunities":["Offer guest checkout"]}]}}
```

## Contract

- `stages` run in order, each `{ name, steps, painPoints?, opportunities? }`. A stage has at least one step, and stage names are unique.
- A step has a `label`, a `score`, and optionally an `actor` (who acts; a step several actors share names them all, `"Customer, Agent"`) and a `touchpoint` (the channel: Email, Website, Phone).
- `score` is Mermaid's journey scale: a whole number from 1 (very negative) to 5 (very positive), 3 neutral.
- `persona` names whose journey it is. `actors`, when given, lists every actor a step names; a step naming any other actor is rejected.
- Steps and notes written apart from the stages (`steps: [{ stage, label, score }]`, `painPoints: [{ stage, text }]`) go under the stage each names; a step naming a new stage starts it. A step or note naming no stage, or a note naming a stage the journey lacks, is rejected with the stages it may name; nothing is dropped.
- A step several actors share names them all, `"Customer, Agent"`; against declared `actors`, a name holding a comma (`"Smith, Jane"`) stays whole.
- Code Mode and generation also read Mermaid's `sections` of `tasks` (and `Task: 5: Actor` strings), `title` for a stage's name, `task` for a step's label, `sentiment`, `emotion` or `rating` for its score (numeric strings too), `channel` for its touchpoint, a list of actors (Mermaid's `Task: 4: Customer, Agent` too) as one shared actor, `pains` and `ideas` for a stage's notes, a persona written as `{ name, description }`, and flat `steps` that each name their `stage`.
- Validation rejects a score off the scale or not whole, an empty or repeated stage, an actor outside `actors`, repeated actors, more than 10 stages, 40 steps, 8 steps in a stage, 4 pain points or opportunities in a stage or 8 actors, and text over its limit (step labels 90 characters, notes 100, stage names 40, actors and touchpoints 32, the persona 80). Each rejection carries a repair hint.
