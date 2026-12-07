# Mindmaps

A mindmap draws a nested topic hierarchy around one central topic: a brainstorm, study notes, a plan. It is a canonical family (`mindmap`), built with `sketchi.buildMindmap`, `POST /api/v1/mindmaps/build`, `sketchi create`, or `generate --type mindmap`.

```json
{"type":"mindmap","spec":{"title":"Team offsite","root":{"label":"Team offsite","children":[{"label":"Location","children":[{"label":"Mountain lodge"},{"label":"City hotel"}]},{"label":"Activities","children":[{"label":"Hiking"},{"label":"Cooking class"}]},{"label":"Food"}]}}}
```

## Contract

- One `root` topic with ordered `children`, nested to any depth up to 8 levels and 200 topics.
- `layout.direction` is `LR` (the default: branches run clockwise from the top right) or `RL` (mirrored: counter-clockwise from the top left).
