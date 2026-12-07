# Flowchart groups

Groups draw labeled regions around flowchart steps that belong together: a team in an approval process, a network zone on a request path, or a phase of a rollout. They are part of the flowchart family, not a family of their own.

```json
{"type":"flowchart","spec":{"title":"Expense approval","nodes":{"submit":"Submit expense report","approved":"Approved?","revise":"Revise the report","pay":"Pay the employee"},"edges":[["submit","approved"],["approved","pay","yes"],["approved","revise","no"],["revise","approved"]],"groups":{"employee":{"label":"Employee","contains":["submit","revise"]},"finance":{"label":"Finance","contains":["pay"]}}}}
```

Pass this to `sketchi create --json`, or its `spec` to `sketchi.buildFlowchart`. Studio's `build_flowchart` and `POST /api/v1/flowcharts/build` take the same spec, and generation adds groups when a prompt groups its steps.

## Contract

- `groups` maps an id to `{ label, contains? }`, at most 8. `contains` lists the nodes (and, for zones, the groups) inside it.
- A node with no `group` and outside every group's list stays ungrouped; grouped and ungrouped nodes may mix.
- A group with no `kind` that no other group lists draws as a frame. Groups that nest or name what they stand for draw as zones; see [architecture zones](./flowchart-zones.md).

Builds reject a group that lists an id that is no node or group (`unknown_member`, with the nearest declared ids in its hint) and a node two groups list when neither group holds the other (`overlapping_containers`).

## Team ownership

A node can name its innermost group: `{ label: "Resubmit the form", group: "applicant" }`.
Declare the group as `{ applicant: { label: "Applicant team" } }`; `contains` is optional.
Use this for team-owned actions, including correction and resubmission steps on a loop.
Each stated action stays a node before the loop returns to the repeated step.

Node groups and `contains` are unioned. A list may repeat the same membership or list a node in an ancestor of its named group. A contradictory direct owner is rejected as `overlapping_containers`; an undeclared node group is `unknown_node_group`. When using both forms in an edit, remove the old conflicting list membership as well as changing the node's `group`.

`set: { nodes: { resubmit: { group: "applicant" } } }` changes a node's group. Removing a group lifts its node memberships to its parent, or clears them when it has no parent. Removing the last node also removes the groups it leaves empty. Architecture zones keep their `contains` lists and nesting.
