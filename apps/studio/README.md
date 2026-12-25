# studio

Studio serves the public Playground at `playground.sketchi.app`, plus the HTTP
and MCP APIs. It deploys as `sketchi-studio`.

## Studio persistence foundation

Persisted Studio routes live at `/projects`, `/projects/:projectId`,
`/diagrams/:diagramId`, and `/diagrams/:diagramId/edit`. Artifact review pages
can save a Playground artifact into a Studio project without changing the
anonymous Playground flow.

The diagram editor captures every edit in the browser's IndexedDB, so a reload or crash restores unsaved work. Each tab
keeps its own unsaved changes; those of a closed tab open in the next one. Save (or Ctrl/Cmd+S)
writes the current drawing to `studio/drawings/<diagramId>.json` and clears the
local draft; the diagram then opens from that drawing instead of its generated
artifact.

Project, diagram, and owner-project membership records are JSON objects under
the `studio/` prefix in the same `SKETCHI_ARTIFACTS` object bucket that stores
generated artifact payloads. Project lists are derived by listing the owner's
membership prefix instead of rewriting one shared index object, so concurrent
saves for the same owner cannot drop each other from the list. The records point
at the durable artifact id rather than copying scene data.

The persistence model supports authenticated owners, but the deployed resolver
currently issues anonymous session-cookie owners until a real product auth
provider is wired. Do not trust arbitrary request headers as auth.
