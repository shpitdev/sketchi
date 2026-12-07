# Quadrant charts

A quadrant chart places items by two measures on a square plot split into four named quadrants: effort against impact, urgency against importance, price against quality. It is a canonical family (`quadrant`), built with `sketchi.buildQuadrantChart`, Studio's `build_quadrant_chart`, `POST /api/v1/quadrant-charts/build`, `sketchi create`, or `generate --type quadrant`.

```json
{"type":"quadrant","spec":{"title":"Effort vs impact","xAxis":{"title":"Effort","low":"Low effort","high":"High effort"},"yAxis":{"title":"Impact","low":"Low impact","high":"High impact"},"quadrants":{"topLeft":"Quick wins","topRight":"Major projects","bottomLeft":"Fill-ins","bottomRight":"Thankless tasks"},"points":[{"label":"Single sign-on","x":0.3,"y":0.85},{"label":"Dark mode","x":0.2,"y":0.4}]}}
```

## Contract

- `xAxis` and `yAxis` are `{ title, low, high }`: the axis's variable and the labels at its low end (left, or bottom) and its high end (right, or top). The labels are free text, so an axis may run from "Urgent" to "Not urgent" when the request draws it that way.
- `quadrants` names the four quadrants by corner, which fixes their order: `topLeft` is low x and high y, `topRight` high x and high y, `bottomLeft` low x and low y, `bottomRight` high x and low y.
- `points: [{ label, x, y, group? }]` places up to 30 items. `x` and `y` run from 0 at the low end to 1 at the high end, so a score out of 100 is score / 100 and 0.5 sits on a middle line. An empty list draws the matrix alone.
- `group` colors a point in the categorical palette, in first-appearance order, and adds a legend; at most six groups. Points without a group are neutral beside grouped ones.
- Validation rejects a score outside 0 to 1, a repeated label, more than 30 points or six groups, blank text, and text too long to place (labels and quadrant names over 40 characters, axis titles over 40, end labels over 30, groups over 30). Each rejection carries a repair hint. No field takes coordinates.
