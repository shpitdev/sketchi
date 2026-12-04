# infra

Sketchi's Cloudflare infrastructure as one [Alchemy](https://alchemy.run) v2 stack: the four
Worker apps with every binding, D1, R2, the telemetry Pipelines and R2 Data Catalog, and a
Sketchi-owned AI Gateway. Each stage gets its own copy. `production` keeps today's names and
custom domains and refuses any plan that deletes or replaces a resource; every other stage is
suffixed with its name and serves on workers.dev only.

Production still deploys through Wrangler and the GitHub workflows. This stack has only run as
the `trial` stage so far.

## Run it

Credentials come from the environment, never from a file in the repo:

| Variable | What |
| --- | --- |
| `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN` | Deploy token for the account |
| `SKETCHI_TELEMETRY_CATALOG_TOKEN` | R2 Data Catalog token for the span sink and table maintenance |
| `ALCHEMY_STAGE` | Stage to plan or deploy; `infra:destroy` reads the stage only from here |
| `SKETCHI_ALLOW_PRODUCTION=1` | Required to run the `production` stage; set it only for a deliberate cutover |
| `SKETCHI_AI_KEY_ANTHROPIC` | Optional: a BYOK provider key stored on the stage's gateway |
| `SKETCHI_WEB_DOMAIN` | Optional, non-production: a sketchi.app hostname for the web Worker |
| `SKETCHI_STUDIO_PREVIEW` | Optional, non-production: upload a Worker Preview of Studio with this name |

```sh
pnpm nx run infra:plan      # what would change
pnpm nx run infra:deploy    # build the apps with Vite and apply
pnpm nx run infra:destroy   # remove every resource in the stage; refuses production
pnpm nx run infra:dev       # local workerd and Vite dev servers; Pipelines and the gateway stay remote
```

The targets set `DO_NOT_TRACK=1`, which turns off Alchemy's usage telemetry; set it yourself when
running `alchemy` directly. A stage that differs from `production` only by case is refused, so it
can't create unprotected copies of production's resources.

State lives in the `sketchi-alchemy-state` Worker in the account, created on first use with
`alchemy state bootstrap`. Local logs and dev data go to `infra/.alchemy/`, which Git ignores.

## Build

Alchemy builds each app with its own `vite.config.ts`. While it does, the configs drop
`@cloudflare/vite-plugin` (Alchemy injects its own) and keep the build inside the app's `dist/`,
because Alchemy names Worker modules relative to the app and Cloudflare cannot start a Worker
whose modules are named `../../dist/...`.
