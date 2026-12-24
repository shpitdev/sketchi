# Preview, Staging and Production Deploys

## PR previews

Every same-repository PR that is ready for review gets a preview of all four apps, whatever its
base, and every push redeploys it. Drafts and forks get none. Each PR is its own stage of the
[Alchemy stack](../infra/README.md), `pr-<number>`, holding one
[Worker Preview](https://developers.cloudflare.com/workers/previews/) of each production Worker. A Preview is a named copy of a Worker with its own code, bindings,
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

PR previews and staging bind the shared preview data, never production's, and carry no secrets:

- D1 `sketchi-community-icons-preview` (icons publishes to it, Studio reads it);
- R2 `sketchi-studio-codemode-artifacts-preview` (Studio's Code Mode artifacts);
- the span stream `sketchi_telemetry_spans_preview`, which feeds the preview catalog in
  `sketchi-telemetry-preview`.

The stack's `preview` stage owns these resources. It has no Workers and, like production,
refuses any plan that deletes or replaces a resource; `infra:destroy` refuses it too. It deploys
only from `main`, through `staging-deploy`, so no PR can change it. Staging and PR
stages reference it with `.ref(..., { stage: "preview" })` and create no D1, bucket or pipeline of
their own. Production-only settings stay off: icons doesn't open real Excalidraw library
submissions, and Studio's daily icon draws are capped at 100.

AI, Browser Run and Worker Loader bindings are the same as production's. Durable Objects run in
each Preview's own namespaces.

## Workflow

`app-preview` runs when a PR opens, reopens, gets a push, becomes ready, returns to draft or
closes. Each run waits for the deploy lock, reads the PR as it is at that moment, and then either
deploys its current head (open and ready) or destroys its previews (draft or closed). Runs that
overlap therefore end in the right state in any order.

To retry, re-run the job or dispatch `app-preview` with the PR number; it does the same check, so
it also cleans up after a draft or closed PR.

PR previews, staging and production share the `cloudflare-pipeline-bound-upload` lock: one deploy
at a time, queued, never cancelled. Every job that holds it times out after 15 minutes.

For routing or rendering changes, replay the relevant scenarios against the Studio preview MCP
(`pr-<number>-sketchi-studio`) and inspect a small set of exported PNGs.

## Cleanup

Closing a PR or returning it to draft runs `infra:destroy` for its stage, which deletes the four
Previews in a few seconds, and marks the preview comment `deleted`. It runs `main`'s code, not the
PR's, so a PR whose install or stack is broken still gets cleaned up. The Workers and the shared
preview data are untouched.

Nothing retries a failed cleanup; dispatch `app-preview` with the PR number. Do the same after
closing a PR that has merge conflicts, because GitHub starts no PR workflow for one. Cloudflare
also evicts the least recently deployed Preview at its limit (100 Free / 500 Paid per Worker).

## Staging

Staging runs `main`. It is the `staging` stage: a Worker Preview named `staging` of each
production Worker, at `staging-<worker>.<account>.workers.dev`, so its URLs never change. Web's
links go to staging's Icons and Playground.

`staging-deploy` runs on a push to `main` that changes `apps/`, `packages/`, `infra/`,
`tools/build-config/` or a shared root build input. The CLI (`apps/cli/`), Markdown under `apps/`
and `packages/`, `infra/README.md`, test directories, Vitest configs and `tsconfig.spec.json`
alone do not trigger it.

A push that changes `infra/` (other than its README) or the span schema deploys the shared preview
data first, then staging, both from the pushed commit. Only that data job uses the `production`
environment; other pushes deploy staging alone, with the `staging` token.

Runs go one at a time, and an old or re-run one never rolls anything back: the data job skips when
`main` has newer data changes, and the staging job skips when a newer `staging-deploy` run exists.
Pushes that start no run, such as docs, CLI changes and the version PR's merge, don't cause a skip.

To retry, dispatch `staging-deploy` from `main`; it deploys both the data and staging at the
current commit. If a data deploy fails, retry it even when a later push has updated staging, because
that push did not deploy the data.

Like production, staging refuses any plan that deletes or replaces a resource, and
`infra:destroy` and `alchemy dev` refuse the stage.

## Required configuration

- GitHub `staging`: `CLOUDFLARE_ACCOUNT_ID` and `ALCHEMY_CLOUDFLARE_API_TOKEN`, the token
  `sketchi-alchemy-pr-preview-ci`, which deploys PR previews and staging. It holds only Workers
  Scripts Write and Secrets Store Write: enough to upload Previews and read Alchemy's state, whose
  access token lives in the account Secrets Store, but no D1, R2, Pipelines or DNS rights.
- GitHub `production` (deployable from `main` only): `ALCHEMY_CLOUDFLARE_API_TOKEN` (the Alchemy
  deploy token), `SKETCHI_TELEMETRY_CATALOG_TOKEN` (production's span sink and catalog
  maintenance token) and `SKETCHI_PREVIEW_TELEMETRY_CATALOG_TOKEN` (the `preview` stage's,
  `sketchi-telemetry-catalog-preview`, scoped to `sketchi-telemetry-preview`). Each catalog keeps
  the token it was given last, so these stay long-lived.

Infisical project `sketchi`, path `/github`, is the source of GitHub environment
secrets: `staging` maps to GitHub `staging`; `prod` maps to GitHub `production`.
Do not combine both environments in repository-wide secrets.

The production Workers must keep workers.dev enabled for Preview URLs; the stack sets
`workersDev: true`.

## Production Worker Deploys

Production is the `production` stage of the [Alchemy stack](../infra/README.md). It deploys only
when someone dispatches [`app-production-deploy`](../.github/workflows/app-production-deploy.yml)
from `main`, which runs `pnpm nx run infra:deploy` with `SKETCHI_ALLOW_PRODUCTION=1`. Merging does
not deploy it, and neither does publishing to npm, which has its own manual workflow,
[`release`](../.github/workflows/release.yml). Alchemy rebuilds and uploads only the apps whose
inputs changed.

The stack owns every production resource: the four Workers with their bindings and
`workers_dev`, D1, both R2 buckets, the span stream, sink, pipeline and catalog, and the
custom domains in [`infra/src/stage.ts`](../infra/src/stage.ts) (`sketchi.app` and
`www.sketchi.app` on web, `icons.sketchi.app`, `playground.sketchi.app` on Studio; the editor
has none). Production refuses any plan that deletes or replaces a resource. A failed deploy
leaves the last deployed version active until the next dispatch. The `production`
environment has no approval gate.

To roll back, revert the change on `main`, then dispatch the deploy. If the change
added a D1 migration that has been applied, keep the migration file byte-for-byte and revert only
the rest: Alchemy refuses to deploy when an applied migration is missing or edited.

Studio binds `SKETCHI_ARTIFACTS` (Code Mode artifacts) and `TELEMETRY_SPANS` (request spans,
including Code Mode usage); each stage binds its own bucket and stream, except that staging and PR
previews bind the `preview` stage's.

Local development binds no span stream (Pipelines have no local emulation), so it exports no
spans. Staging and every preview share the preview spans stream; the
`url.full` attribute of `playground.request` names the preview host, and
`pnpm db --preview` queries what a preview recorded.

To check that a preview records a call, send it with a unique `x-sketchi-run-id`
and wait about two minutes for the sink to roll. Then
`pnpm db --preview -c "FROM usage_events WHERE run_id = '<id>'"` returns its
usage row, and `span_tree` on its `trace_id` returns its spans.
