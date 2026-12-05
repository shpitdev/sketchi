# App Preview Deploys

## PR previews

A same-repository PR to `main` with the `preview` label gets a preview of all four apps, and
every push redeploys it. Each PR is its own stage of the [Alchemy stack](../infra/README.md),
`pr-<number>`, holding one [Worker Preview](https://developers.cloudflare.com/workers/previews/)
of each production Worker. A Preview is a named copy of a Worker with its own code, bindings,
variables and Durable Object namespaces; it never becomes a production version.

| App      | Worker               | Preview URL                                            |
| -------- | -------------------- | ------------------------------------------------------ |
| `web`    | `sketchi-web`        | `pr-<number>-sketchi-web.<account>.workers.dev`        |
| `studio` | `sketchi-studio`     | `pr-<number>-sketchi-studio.<account>.workers.dev`     |
| `icons`  | `sketchi-icons`      | `pr-<number>-sketchi-icons.<account>.workers.dev`      |
| `editor` | `sketchi-excalidraw` | `pr-<number>-sketchi-excalidraw.<account>.workers.dev` |

Web's preview links to the Icons and Playground previews of the same PR. `web`, `studio` and
`icons` are public product surfaces; `editor` is internal and not linked from public
navigation.

A first preview run takes about two minutes. Later pushes rebuild and upload only the apps whose
inputs changed: about 1.5 minutes when one app changed, under a minute when none did.

## Data isolation

Previews bind the shared preview data, never production's, and carry no secrets:

- D1 `sketchi-community-icons-preview` (icons publishes to it, Studio reads it);
- R2 `sketchi-studio-codemode-artifacts-preview` (Studio's Code Mode artifacts);
- the span stream `sketchi_telemetry_spans_preview`, which feeds the preview catalog in
  `sketchi-telemetry-preview`.

The stack's `preview` stage owns these resources. It has no Workers and, like production,
refuses any plan that deletes or replaces a resource; `infra:destroy` refuses it too. It deploys
only from `main`, through `preview-data-deploy` (on a push that changes `infra/` or the span
schema, or by dispatch), so no PR can change it. A PR stage references it with
`.ref(..., { stage: "preview" })` and creates no D1, bucket or pipeline of its own. Production-only settings stay off: icons doesn't open real Excalidraw library
submissions, and Studio's daily icon draws are capped at 100.

AI, Browser Run and Worker Loader bindings are the same as production's. Durable Objects run in
each Preview's own namespaces.

## Workflow and comments

`app-preview` runs on a labelled PR's pushes, on adding the `preview` label, and on close.
Unlabelled PRs deploy nothing, adding another label runs nothing, and forks are excluded. Pushes
deploy only PRs to `main`; closing cleans up a PR to any base.

The deploy job:

1. checks out the PR head and fails if its `infra/` predates Alchemy previews (rebase onto
   `main`);
2. once it holds the deploy lock, skips unless the PR is still open at this run's commit, so a
   deploy queued at close time doesn't recreate the previews and an older push can't overwrite a
   newer one;
3. deploys stage `pr-<number>` and reads each app's URL from the stack's outputs. Only this step
   gets the Cloudflare token; install and builds run without it;
4. updates one sticky bot comment (`<!-- sketchi-preview -->`) with the status, each app's URL,
   the commit and the workflow run.

Manual dispatch takes an open same-repository PR number, including a stacked PR whose base is
not `main`, and adds the `preview` label first so a later close cleans up.

Deploys and cleanups share `cloudflare-pipeline-bound-upload` with production deploys: one at a
time, queued, never cancelled. Every job that holds it times out after 15 minutes.

For routing or rendering changes, replay the relevant scenarios against the Studio preview MCP
(`pr-<number>-sketchi-studio`) and inspect a small set of exported PNGs.

## Cleanup

Closing a PR that has the `preview` label or a preview comment runs `infra:destroy` for its
stage, which deletes the four Previews in a few seconds, and marks the comment `deleted`. The
Workers and the shared preview data are untouched.

Nothing retries a failed cleanup. If `cleanup-preview` fails, re-run it, or destroy the stage by
hand with a token that can upload Workers:
`ALCHEMY_STAGE=pr-<number> pnpm nx run infra:destroy`. Cloudflare also evicts the least recently
deployed Preview at its limit (100 Free / 500 Paid per Worker).

## Required configuration

- GitHub `staging`: `CLOUDFLARE_ACCOUNT_ID` and `ALCHEMY_CLOUDFLARE_API_TOKEN`, the PR preview
  token `sketchi-alchemy-pr-preview-ci`. It holds only Workers Scripts Write and Secrets Store
  Write: enough to upload Previews and read Alchemy's state, whose access token lives in the
  account Secrets Store, but no D1, R2, Pipelines or DNS rights.
- GitHub `production` (deployable from `main` only): `ALCHEMY_CLOUDFLARE_API_TOKEN` (the Alchemy
  deploy token), `SKETCHI_TELEMETRY_CATALOG_TOKEN` (production's span sink and catalog
  maintenance token) and `SKETCHI_PREVIEW_TELEMETRY_CATALOG_TOKEN` (the `preview` stage's,
  `sketchi-telemetry-catalog-preview`, scoped to `sketchi-telemetry-preview`). Each catalog keeps
  the token it was given last, so these stay long-lived. Its `CLOUDFLARE_API_TOKEN` is the
  Wrangler deploy token, kept for a rollback.

Infisical project `sketchi`, path `/github`, is the source of GitHub environment
secrets: `staging` maps to GitHub `staging`; `prod` maps to GitHub `production`.
Do not combine both environments in repository-wide secrets. `GRAPHITE_TOKEN` is
optional and is not required by these workflows.

The production Workers must keep workers.dev enabled for Preview URLs; the stack sets
`workersDev: true`.

## Production Worker Deploys

Production is the `production` stage of the [Alchemy stack](../infra/README.md). A push to
`main` runs `app-production-deploy`, which runs `pnpm nx run infra:deploy` with
`SKETCHI_ALLOW_PRODUCTION=1`; a manual dispatch runs the same deploy. The
[push filter](../.github/workflows/app-production-deploy.yml) covers `apps/`, `packages/`,
`infra/`, `tools/scenarios/`, `tools/build-config/` and shared root build inputs. Project
READMEs, test directories, Vitest configs and `tsconfig.spec.json` alone do not trigger it.
Alchemy rebuilds and uploads only the apps whose inputs changed. Deploys run one at a time,
in the `cloudflare-pipeline-bound-upload` queue shared with Previews.

The stack owns every production resource: the four Workers with their bindings and
`workers_dev`, D1, both R2 buckets, the span stream, sink, pipeline and catalog, and the
custom domains in [`infra/src/stage.ts`](../infra/src/stage.ts) (`sketchi.app` and
`www.sketchi.app` on web, `icons.sketchi.app`, `playground.sketchi.app` on Studio; the editor
has none). Production refuses any plan that deletes or replaces a resource. A failed deploy
leaves the last deployed version active until the next push or dispatch. The `production`
environment has no approval gate.

The Wrangler configs no longer deploy production or previews; local development and the
Wrangler dry-runs still read them, so they keep production's names, resource IDs and
`migrations`. Their `previews` blocks are unused and go with the configs. Because Alchemy declares Durable Objects
through `exports`, Cloudflare refuses a `wrangler deploy` or `wrangler rollback` of the icons
or Studio Worker unless the config declares every Durable Object class under `exports`
instead of `migrations`.

Studio binds `SKETCHI_ARTIFACTS` (Code Mode artifacts) and `TELEMETRY_SPANS` (request spans,
including Code Mode usage); each stage binds its own bucket and stream, and PR previews bind the
`preview` stage's.

`TELEMETRY_SPANS` is not `remote`, so local development writes to a local stream
rather than production's. Every preview shares the preview spans stream; the
`url.full` attribute of `playground.request` names the preview host. The spans
path is described in [architecture](architecture.md#persistence-and-telemetry),
and `pnpm db --preview` queries what a preview recorded.

To check that a preview records a call, send it with a unique `x-sketchi-run-id`
and wait about two minutes for the sink to roll. Then
`pnpm db --preview -c "FROM usage_events WHERE run_id = '<id>'"` returns its
usage row, and `span_tree` on its `trace_id` returns its spans.
