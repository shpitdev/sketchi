# infra

Sketchi's Cloudflare infrastructure as one [Alchemy](https://alchemy.run) v2 stack: the four
Worker apps with every binding, D1, R2, and the telemetry Pipelines and R2 Data Catalog. What a
stage holds depends on its name:

| Stage | Holds | Deployed by |
| --- | --- | --- |
| `production` | the production Workers, their data and custom domains; refuses any plan that deletes or replaces a resource | `app-production-deploy`, on every push to `main` that reaches the apps or this stack |
| `preview` | only the data every PR preview shares: D1, the Studio artifacts bucket and span storage; protected like production | `preview-data-deploy`, on a push to `main` that changes this stack or the span schema, or by dispatch; never from a PR |
| `pr-<number>` | a Worker Preview of each production Worker, bound to the `preview` stage's data | `app-preview`, on each push to a PR labelled `preview`; destroyed when the PR closes |
| anything else | its own copy of everything, suffixed with the stage, on workers.dev only | by hand |

Studio still sends model calls through the shared `google-ai-studio` AI Gateway, which this
stack does not manage. [Preview deploys](../docs/preview-deploys.md) covers the PR workflow.

## Run it

Credentials come from the environment, never from a file in the repo:

| Variable | What |
| --- | --- |
| `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN` | Deploy token for the account |
| `SKETCHI_TELEMETRY_CATALOG_TOKEN` | R2 Data Catalog token for the span sink and table maintenance. The catalog keeps the token it was given last, so `production` and `preview` need their long-lived ones (GitHub `production` secrets `SKETCHI_TELEMETRY_CATALOG_TOKEN` and `SKETCHI_PREVIEW_TELEMETRY_CATALOG_TOKEN`), not a short-lived token. `pr-<number>` stages don't read it |
| `ALCHEMY_STAGE` | Stage to plan or deploy; `infra:destroy` reads the stage only from here |
| `SKETCHI_ALLOW_PRODUCTION=1` | Required to run the `production` stage; CI sets it |
| `SKETCHI_WEB_DOMAIN` | Optional, non-production: `name[,alias...]` sketchi.app hostnames for the web Worker |

```sh
pnpm nx run infra:plan      # what would change
pnpm nx run infra:deploy    # build the apps with Vite and apply
pnpm nx run infra:destroy   # remove every resource in the stage; refuses production and preview
pnpm nx run infra:dev       # local workerd and Vite dev servers; Pipelines stay remote
```

The targets run in `infra/` and set `DO_NOT_TRACK=1`, which turns off Alchemy's usage telemetry;
set it yourself when running `alchemy` directly, from this directory. A stage that differs from
`production` or `preview` only by case is refused, so it can't create unprotected copies of
their resources.

`alchemy plan` compares the stack with Alchemy's state, not with Cloudflare. To find changes made
outside the stack, such as a Wrangler rollback, run `alchemy drift`; `alchemy drift --repair`
redeploys what drifted.

State lives in the `sketchi-alchemy-state` Worker in the account, created on first use with
`alchemy state bootstrap`. Local logs and dev data go to `infra/.alchemy/`, which Git ignores.

`infra:destroy` does not empty R2 buckets; empty a stage's buckets first or the destroy stops at
them.

## Build

Alchemy builds each app with its own `vite.config.ts`. While it does, the configs drop
`@cloudflare/vite-plugin` (Alchemy injects its own) and keep the build inside the app's `dist/`,
because Alchemy names Worker modules relative to the app and Cloudflare cannot start a Worker
whose modules are named `../../dist/...`.
