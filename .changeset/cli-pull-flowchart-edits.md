---
"@sketchi/cli": minor
---

`sketchi pull` keeps a flowchart record canonical when the canvas was shared from the record's current revision and flowchart edits account for every change on it. Moved steps keep their new positions through later edits, and an unchanged canvas adds no revision. Styling, resizing, reshaped arrows, loose shapes and canvases from older revisions still detach the record. `sketchi share` now marks each element with the diagram and revision it came from.
