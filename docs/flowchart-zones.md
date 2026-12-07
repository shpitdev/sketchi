# Architecture zones and infrastructure shapes

Zones are flowchart groups that nest and say what they stand for: a cloud or an on-prem data center, a corporate, on-prem or hybrid network, a region, an availability zone, a VPC and its subnets, a cluster and its namespaces. Infrastructure shapes draw a node as a database cylinder, a queue, a document or a storage bucket. Together they draw the architecture diagrams developers ask for most, such as an AWS three-tier app, inside the flowchart family.

```json
{"type":"flowchart","spec":{"title":"AWS three-tier app","direction":"LR","logos":true,"nodes":{"users":"Users","alb":"Application Load Balancer","api":"ECS API service","rds":{"label":"RDS PostgreSQL","shape":"database"},"s3":{"label":"S3 assets bucket","shape":"storage"}},"edges":[["users","alb"],["alb","api"],["api","rds"],["api","s3"]],"groups":{"region":{"label":"us-east-1","kind":"region","contains":["vpc","s3"]},"vpc":{"label":"VPC 10.0.0.0/16","kind":"vpc","contains":["public","private","data"]},"public":{"label":"Public subnet","kind":"subnet","contains":["alb"]},"private":{"label":"Private subnet","kind":"subnet","contains":["api"]},"data":{"label":"Database subnet","kind":"subnet","contains":["rds"]}}}}
```

Pass this to `sketchi create --json`, or its `spec` to `sketchi.buildFlowchart`. Studio's `build_flowchart` and `POST /api/v1/flowcharts/build` take the same spec, and generation nests zones and sets shapes when a prompt describes an architecture. The docs tell models to give infrastructure nodes their shape, entries and ends included: `database` for databases, `document` for files, archives and reports, `queue` for queues, streams and topics, `storage` for buckets and object stores.

With `logos`, each node whose label names a product draws its logo: `exact` when the label names that product ("PostgreSQL"), and a vendor's logo only on a label that names the vendor ("Cloudflare Workers" takes `cloudflare`, "Ingress controller" no `kubernetes`). A node's `icon` names a logo its label does not, and builds drop a vendor's or platform's logo on a node whose label does not name it with an `icon_dropped` warning. A product's own logo is never questioned.

## Contract

Additive to [flowchart groups](./flowchart-groups.md):

- A group's `contains` may list other groups. Nesting is read from those lists, never out of ids or labels; a group may list members at any depth, so a region can list the bucket beside its VPC and the VPC its subnets, and Sketchi derives the tree. A group no other group lists sits inside the smallest group holding all its nodes.
- `groups[].kind` is one of `cloud`, `datacenter`, `network`, `region`, `zone`, `vpc`, `subnet`, `cluster` or `namespace`. It says what a zone stands for and sets how it draws. It is a closed set so a model picks a drawn treatment, not free text.
- `nodes[id].shape` is one of `database`, `queue`, `document` or `storage`. A node's role (entry, step, decision, end) comes from its edges whatever its shape, so a database a request ends at needs no more than its shape. A node given no shape whose label names a database ("Oracle database", "Orders DB", "Postgres replica") draws as one; a step that acts on one ("Write to database") does not.
- A node sits in its named `group`, or the innermost group that lists it when it names none. A list can also place it in an ancestor of its named group; a different direct owner is refused.
- Zones nest at most 4 deep (a cloud, a region, a VPC and a subnet), and a flowchart keeps at most 8 groups.

Builds reject a group that lists an id that is no node or group (`unknown_member`, with the nearest declared ids in its hint), groups that list each other in a cycle (`group_cycle`), two groups that share a member without one holding the other (`overlapping_containers`), and zones nested deeper than 4 (`flowchart_too_large`).

Generation checks the zones a prompt places things in: "ALB (public subnet)", "API in the VPC's private subnet", "the VPC, queue and table are all in eu-west-1, in our AWS cloud", a line headed by a zone ("on-prem data center: … on the corporate network") and "staff and ERP, both on the corporate network". A step or zone drawn outside the zone the prompt puts it in (`flowchart_containment_wrong`), one group drawn for two zones the prompt nests, such as "Production VPC (eu-west-1)" (`flowchart_zone_merged`), or a step drawn inside an inner zone whose members the prompt names without it, such as the queue it lists beside the VPC (`flowchart_containment_unstated`), costs one repair call. An MCP build given the prompt as `request` reports them as warnings.
