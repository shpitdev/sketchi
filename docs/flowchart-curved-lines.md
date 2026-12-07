# Curved flowchart lines

A flowchart document with `curved: true` (IR `layout.edgeRouting: "curved"`)
draws its lines as curves. They follow the routes square lines take, so they
keep the same guarantees: no line through a node or along another, labels
clear, and ports where the router puts them.

`curved` is opt-in. The CLI, the generate API and the MCP's `buildFlowchart`
read it from the document, `editFlowchart` sets it with
`{ op: "set", curved }`, and a request that asks for curved lines gets
`curved: true`.
