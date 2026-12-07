# Org charts

An org chart draws who reports to whom: a card for each person or position with their name, title and department, each manager above the reports they lead, assistants beside their manager, and dotted-line (matrix) reports as secondary lines. It is a canonical family (`org-chart`), built with `sketchi.buildOrgChart`, Studio's `build_org_chart`, `POST /api/v1/org-charts/build`, `sketchi create`, or `generate --type org-chart`.

```json
{"type":"org-chart","spec":{"title":"Startup team","people":[{"id":"ceo","name":"Ada Lovelace","title":"CEO"},{"id":"ea","name":"Grace Hopper","title":"Executive Assistant","manager":"ceo","assistant":true},{"id":"cto","name":"Alan Turing","title":"CTO","department":"Engineering","manager":"ceo"},{"id":"dev","name":"Ken Thompson","title":"Engineer","department":"Engineering","manager":"cto"},{"id":"cpo","name":"Radia Perlman","title":"CPO","department":"Product","manager":"ceo"}],"dottedLines":[{"report":"dev","manager":"cpo"}]}}
```

## Contract

- A person has a unique `id` (no colon), a `name`, an optional `title` and `department`, and `manager`: the id of the person they report to. Only the top person has no manager; `forest: true` draws several trees side by side, each with a top of its own.
- `assistant: true` draws an assistant beside their manager, off the reporting line; an assistant has no reports. `avatar: true` draws an initials placeholder for a photo.
- `dottedLines: [{ id, report, manager, label? }]` are secondary reports: `report` also answers to `manager` outside the solid line. A dotted line joins two different people and never repeats a solid one. `label` carries the scope or reason the request states for it, such as "for clinical systems". A single dotted line written as an object reads as a list of one.
- `groupByDepartment: true` draws each department below the top as a labeled region.
- Code Mode and generation also read `reportsTo`, `managerId` and `parent` for `manager`, `role`, `position` and `jobTitle` for `title`, `team` for `department`, `kind: "assistant"`, a person's `directReports` (ids), explicit `reportingLines: [{ manager, report }]`, and dotted lines written on a person (`dottedLineTo: "cfo"`) or as `{ from, to }` (from reports to to). A dotted line without an id takes `<report>-dotted-<manager>`.
- Validation rejects an unknown manager, a person managing themselves, a reporting cycle, more than one top person without `forest`, an assistant without a manager or with reports, a malformed or repeated dotted line, a colon in an id, repeated ids, names over 60 characters and titles over 80, chains deeper than 12 levels, and more than 100 people or 24 dotted lines. Each rejection carries a repair hint.
