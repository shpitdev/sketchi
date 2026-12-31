# infra

Sketchi's application [Alchemy](https://alchemy.run) v2 stack manages the four
Worker apps with every binding, D1, R2, and the telemetry Pipelines and R2 Data Catalog. What a
stage holds depends on its name:

| Stage | Holds | Deployed by |
| --- | --- | --- |
| `production` | the production Workers, their data and custom domains; refuses any plan that deletes or replaces a resource | `app-production-deploy`, by manual dispatch from `main` only |
| `preview` | only the data staging and every PR preview share: D1, the Studio artifacts bucket and span storage; protected like production | `staging-deploy`, before `staging`, on a push to `main` that changes this stack or the span schema, or by dispatch; never from a PR |
| `staging` | a Worker Preview of each production Worker, running `main` and bound to the `preview` stage's data; protected like production | `staging-deploy`, on every push to `main` that reaches the apps or this stack, or by dispatch |
| `pr-<number>` | a Worker Preview of each production Worker, bound to the `preview` stage's data | `app-preview`, on each push to a ready PR; destroyed when the PR closes or returns to draft |
| anything else | its own copy of everything, suffixed with the stage, on workers.dev only | by hand |

Studio still sends model calls through the shared `google-ai-studio` AI Gateway, which this
stack does not manage. [Preview deploys](../docs/preview-deploys.md) covers the workflows.

## Run it

Credentials come from the environment, never from a file in the repo:

| Variable | What |
| --- | --- |
| `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN` | Deploy token for the account |
| `SKETCHI_TELEMETRY_CATALOG_TOKEN` | R2 Data Catalog token for the span sink and table maintenance. The catalog keeps the token it was given last, so `production` and `preview` need their long-lived ones (GitHub `production` secrets `SKETCHI_TELEMETRY_CATALOG_TOKEN` and `SKETCHI_PREVIEW_TELEMETRY_CATALOG_TOKEN`), not a short-lived token. `staging` and `pr-<number>` don't read it |
| `ALCHEMY_STAGE` | Stage to plan or deploy; `infra:destroy` reads the stage only from here |
| `SKETCHI_ALLOW_PRODUCTION=1` | Required to run the `production` stage; CI sets it |
| `SKETCHI_WEB_DOMAIN` | Optional, non-production: `name[,alias...]` sketchi.app hostnames for the web Worker |

```sh
pnpm nx run infra:plan      # what would change
pnpm nx run infra:deploy    # build the apps with Vite and apply
pnpm nx run infra:destroy   # remove every resource in the stage; refuses production, preview and staging
pnpm nx run infra:dev       # every app locally; see below
```

The targets run in `infra/` and set `DO_NOT_TRACK=1`, which turns off Alchemy's usage telemetry;
set it yourself when running `alchemy` directly, from this directory. A stage that differs from
`production`, `preview` or `staging` only by case is refused, so it can't create unprotected
copies of their resources.

`alchemy plan` compares the stack with Alchemy's state, not with Cloudflare. To find changes made
outside the stack, such as a rollback in the dashboard, run `alchemy drift`; `alchemy drift
--repair` redeploys what drifted.

State lives in the `sketchi-alchemy-state` Worker in the account, created on first use with
`alchemy state bootstrap`. Local logs and dev data go to `infra/.alchemy/`, which Git ignores.

`infra:destroy` does not empty R2 buckets; empty a stage's buckets first or the destroy stops at
them.

## Domain security

The independent `sketchi-app-zone` stack uses the account's default Alchemy state store.
It sets minimum TLS 1.2 and declares that sketchi.app sends no mail. Before enabling mail,
update the SPF and DMARC records in [alchemy.zone.ts](alchemy.zone.ts).

From `infra/`, with `DO_NOT_TRACK=1` and `SKETCHI_ALLOW_PRODUCTION=1` set, run
`pnpm exec alchemy plan --config alchemy.zone.ts --stage production`. Review the zone
changes, then replace `plan` with `deploy` to apply them independently of app releases.

## Local development

`pnpm dev` (`infra:dev`) runs every app; `pnpm nx dev <app>` runs `alchemy dev --include <App>`
for one. The stage defaults to `dev_<user>`. Under `alchemy dev` the stack:

- keeps its state in `infra/.alchemy/` instead of the account's state store, so a dev stage
  never touches deployed state or another developer's;
- serves each app through its Vite dev server, with the Worker code in local workerd, on the
  app's port from `tools/build-config/workers.ts`;
- emulates D1, R2 and Durable Objects locally, with data in `infra/.alchemy/local/`;
- leaves out span storage, because Pipelines have no local emulation; apps then skip span export;
- reaches the account only for Workers AI and Browser Run, through short-lived edge preview
  sessions that end with the process.

So a dev session creates nothing in Cloudflare that outlives it. Delete `infra/.alchemy/` to
reset local data. Values in `infra/.env` override a few app variables in dev only:
`SKETCHI_ICONS_URL` and `SKETCHI_PLAYGROUND_URL` for web, and `COMMUNITY_ADMIN_TOKEN` and the
`EXCALIDRAW_LIBRARY_*` stand-ins for icons.

## Build

Alchemy builds each app with its own `vite.config.ts` and injects its Cloudflare plugin with the
stack's bindings. A standalone `pnpm nx build <app>` adds the same plugin itself, through
`tools/build-config/worker-vite.ts`, with the entry and compatibility settings the stack deploys,
and writes the Worker to the app's `dist/`. The build stays inside the app because Alchemy names
Worker modules relative to it, and Cloudflare cannot start a Worker whose modules are named
`../../dist/...`.
