# Class diagrams

A class diagram draws an object model: classes, interfaces and enums with their attributes and methods, and the UML relationships between them, each with its own line and head. It is a canonical family (`class`), built with `sketchi.buildClassDiagram`, Studio's `build_class_diagram`, `POST /api/v1/class-diagrams/build`, `sketchi create`, or `generate --type class`.

```json
{"type":"class","spec":{"title":"Shapes","classes":[{"id":"Shape","kind":"abstract","attributes":["# x: double"],"methods":["+ area(): double {abstract}"]},{"id":"Circle","attributes":["- radius: double"],"methods":["+ area(): double"]},{"id":"Canvas","methods":["+ add(s: Shape): void"]}],"relationships":[{"kind":"inheritance","from":"Circle","to":"Shape"},{"kind":"aggregation","from":"Canvas","to":"Shape","fromMultiplicity":"1","toMultiplicity":"0..*","toRole":"shapes"}]}}
```

## Contract

- A class has a unique `id` (no colon or space), an optional `name` (the id when omitted), an optional `kind` (`class`, `abstract`, `interface` or `enum`), an optional `stereotype` of its own, `attributes` and `methods`. An enum lists its values as attributes, and Code Mode and generation also read them from `values`.
- An attribute has a `name`, an optional `type`, a `visibility` (`public`, `private`, `protected`, `package`) and `static`. A method has a `name`, `params` (`{ name, type? }`), an optional `returns`, a `visibility`, `static` and `abstract`. Code Mode and generation also read a member written on one line as UML writes it: `"- radius: double"`, `"+ count: int {static}"`, `"+ draw(ctx: Canvas): void {abstract}"`, with `+`, `-`, `#`, `~` or a visibility word in front and `{static}`, `{abstract}`, `static` or `abstract` as markers.
- A relationship has a `kind`, `from` and `to`, and an optional `label`. `inheritance`: `from` extends `to`. `realization`: `from` implements the interface `to`. `composition` and `aggregation`: `from` is the whole, `to` the part. `association`: the two know each other. `dependency`: `from` uses `to`. Code Mode and generation read `extends`, `implements`, `uses` and the like as kinds, and `source`/`target` for `from`/`to`.
- Associations, compositions and aggregations carry `navigable` (an open arrow at `to`), `fromMultiplicity`, `toMultiplicity` (`1`, `0..1`, `*`, `1..*`, `2..4`; `many` and `0..n` read as UML's), `fromRole` and `toRole`. Other kinds carry none, and a composition's whole is `1` or `0..1`.
- An interface extends only interfaces, a class implements an interface rather than extending it, a realization targets an interface, and no class extends itself through any chain. At most 30 classes, 30 members per class, 300 members and 60 relationships, names of at most 64 characters and members of at most 96. Each rejection carries a repair hint.
