# Venn diagrams

A Venn diagram draws what two or three sets share: one circle per set, its label outside it, and the items of each region (only in one set, in two, or in all three) inside exactly that region. It is a canonical family (`venn`), built with `sketchi.buildVennDiagram`, Studio's `build_venn_diagram`, `POST /api/v1/venn-diagrams/build`, `sketchi create`, or `generate --type venn`.

```json
{"type":"venn","spec":{"title":"iOS vs Android","sets":[{"id":"ios","label":"iOS"},{"id":"android","label":"Android"}],"regions":[{"sets":["ios"],"items":["Apple Pay"]},{"sets":["android"],"items":["Google Pay"]},{"sets":["ios","android"],"items":["Push notifications","Dark mode"]}]}}
```

## Contract

- `sets: [{ id, label, color? }]`: two or three sets, with distinct ids and labels (40 characters at most). `color` is a palette name (`blue`, `orange`, `green`, `yellow`, `pink`, `violet`, `red`, `gray`; matched case-insensitively against those names only) or a `#rrggbb` hex; sets without one take blue, orange and green in order.
- `regions: [{ sets, label?, items?, count? }]`: a region holds what lies in exactly its `sets` and in no other set. `["a"]` is only in a, `["a", "b"]` is in a and b but not c, in any key order. Each combination appears once. A region holds `items` (phrases of at most 60 characters, at most 12 per region and 40 in all) or a `count`, not both; `label` names the overlap itself ("Shared"). Regions the request leaves empty are omitted; an empty `items` list draws nothing, and so does a `count` of 0 in a diagram that lists items and no positive count. In a diagram of counts alone every count draws, 0 included. An item's own line breaks are kept as line boundaries.
- No field takes coordinates or sizes: area-proportional diagrams are out of scope.
- Code Mode and generation also read a set without an `id` (it takes its label), regions that name sets by label, a lone set name for a list of one, a lone region object for a list of one, `in` for `sets` and `members` for `items`; any other non-list `regions` is rejected. A set may instead list its whole membership as `items`; each item then joins the region of exactly the sets that list it, merged into a stated region of the same sets.
- Validation rejects one set or four, a repeated set id or label, an unknown color, a region naming a set that does not exist or a set twice, two regions for one combination, a region with both items and a count, text over its limit, and more than 12 items in a region or 40 in all. Each rejection carries a repair hint.
