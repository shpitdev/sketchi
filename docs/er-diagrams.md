# ER diagrams

An ER diagram draws a database schema: tables with their columns and keys, and the relationships between them, each end marked with its cardinality in crow's-foot notation. It is a canonical family (`er`), built with `sketchi.buildErDiagram`, Studio's `build_er_diagram`, `POST /api/v1/er-diagrams/build`, `sketchi create`, or `generate --type er`.

```json
{"type":"er","spec":{"title":"Shop","entities":[{"id":"customers","fields":["id uuid PK","email text UK"]},{"id":"orders","fields":["id uuid PK","customer_id uuid FK","shipped_at date?"]}],"relationships":[{"from":"orders.customer_id","to":"customers.id","fromCardinality":"zero-or-many","toCardinality":"one","label":"places"}]}}
```

## Contract

- An entity has a unique `id` (no dot, colon or space), an optional `name` (the id when omitted) and `fields`. A field has a `name`, an optional `type` and the markers `pk`, `fk`, `unique` and `nullable`. Code Mode and generation also read a field written on one line, `"name type markers"`: `"order_id uuid PK FK"`, `"email text UK"`, `"note text?"` for nullable. Markers close the line, `NOT NULL` is dropped, and the type is whatever lies between.
- A relationship has `from`, `to`, `fromCardinality`, `toCardinality` and an optional `label`. Each end names an entity or, when the relationship runs through a column, `entity.field`: the foreign key at one end and the key it references at the other. An end without a field, opposite one with a field, attaches to its entity's single primary key.
- Each cardinality is how many rows of that end's entity relate to one row of the other: `one`, `zero-or-one`, `many`, `one-or-many` or `zero-or-many`. An order has one customer and a customer zero or many orders: from `orders.customer_id` (`zero-or-many`) to `customers.id` (`one`). Code Mode reads aliases such as `1`, `0..1`, `*`, `1..*`, `0..*` and `one or more`, and `source`/`target` for `from`/`to`.
- At most 30 entities, 40 fields per entity, 240 fields and 60 relationships, names and types of at most 64 characters. Ends must name existing entities and fields, names may not repeat, a primary key is never nullable, and a self-reference runs between two different fields. Each rejection carries a repair hint.
