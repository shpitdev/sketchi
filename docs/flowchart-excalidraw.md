# Flowchart edits from Excalidraw

Import `flowchartEditsFromExcalidraw` and `StoredFlowchartDocumentSchema` from
`@shpitdev/sketchi/flowchart`, and `ExcalidrawFile` from `@shpitdev/sketchi/drawing/excalidraw`.
Decode the saved `document` artifact with `StoredFlowchartDocumentSchema` and
the edited canvas with `ExcalidrawFile`. Pass the document's `spec` and the
canvas's `elements` to the reader. If you have the original export, pass its
`elements` as the third argument so drag detection uses the exact original
positions, including any layout changes from resolved logos.
Pass the returned `edits` to `editFlowchart` with the original artifact ID, unless
`edits` is empty. `unrecognizedElements` are live canvas elements the reader did
not associate with the flowchart. The reader does not write artifacts.

## Element IDs

Preserve IDs when editing exported elements. The reader re-renders the stored
flowchart and matches elements by ID, not position or array order.

| Element | ID |
| --- | --- |
| Step shape | `node:<step-id>` |
| Step label | `label:<step-id>` |
| Step note | `description:<step-id>` |
| Arrow | `edge:<source-id>-><target-id>`, one per pair even when a document edge lists several ends |
| Arrow label | `edge:<source-id>-><target-id>:label` |
| Group frame or zone | `group:<group-id>` |
| Lane band | `lane:${encodeURIComponent(laneId)}`; a collision adds `@<n>` to the base, and later wrapped bands append `:<pool-number>` (starting at `:2`) |
| Lane header and label | `<band-id>:header` and `<band-id>:label` |
| Rendered logo | `<owner-id-with-punctuation-replaced-by-hyphens>-icon`, with numeric suffixes for collisions or drawn parts. The logo shares its owner's shape group or frame. |

Labels use Excalidraw's `originalText` when present, not the displayed wrapping.
Sketchi stores an arrow label unbound, beside its arrow. A downloaded, exported or shared
drawing binds the label to its arrow, so the two move together in Excalidraw, unless it
would then cover a shape or other words, touch another arrow or hide a loop. The reader accepts both.
A step label must stay bound to the step. If you unbind it, it is kept as loose
text, and any newly bound text becomes the step label.
Changing a step's note text sets its note, and deleting the note text clears it.
Rewrapping a note without changing its words is not an edit.
Moving a step by more than one canvas unit on either axis pins the top-left
of its box. If its center lands in exactly one different lane, the step also
changes lanes. Later edits lay out the unpinned steps around the pinned ones;
groups and lane bands can move to keep their steps together. If fixed positions
conflict, the pins take precedence. To return a step to automatic layout, set
`position: null` on that step in an `editFlowchart` `set` edit.
Group membership is not read back: moving a step into another group's frame
or changing its `frameId` does not move it to that group. Styling and changes
to lane and group decorations do not carry over.

Missing elements and elements marked `isDeleted` both count as deletions. Deleting
a step removes its old connections without drawing a new arrow between its neighbors.
Any logo, note, or shape strokes left behind by a deleted step are returned separately.
Deleting or unbinding an arrow between surviving steps removes that connection.
Rebinding an arrow to other steps changes the connection to match.
In a flowchart that depicts components, an arrow can also be bound to a group. The
reader keeps it on that group, and binding an arrow to a group's frame or zone connects
the group. If every step in a group is deleted, an arrow left on it is returned as unrecognized.
To add a step, give a new rectangle, ellipse, or diamond bound text and join it
directly to a surviving step with a bound arrow. On a chart with lanes, put the
new step inside a lane. Its document ID is assigned from the editor ID, with a
`step-` prefix and a suffix if needed. Loose text, unbound arrows, and pasted
shapes not joined to the flowchart stay separate. Canvas changes can still fail
`editFlowchart` validation, for example if removing an arrow isolates a step.
