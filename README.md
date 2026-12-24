<p align="center">
  <img src="apps/web/public/icon.svg" alt="Sketchi" width="112" height="112" />
</p>

<h1 align="center">Sketchi</h1>

<p align="center">
  <strong>Excalidraw diagrams from a description.</strong><br />
  Describe a system or a process in a sentence. Sketchi draws it with each product's logo, and every part stays editable.
</p>

<p align="center">
  <a href="https://sketchi.app/"><img alt="Website" src="https://img.shields.io/badge/sketchi.app-live-765264" /></a>
  <a href="https://www.npmjs.com/package/sketchi"><img alt="npm version" src="https://img.shields.io/npm/v/sketchi?logo=npm&color=CB3837" /></a>
  <a href="https://nx.dev/"><img alt="Nx" src="https://img.shields.io/badge/Nx-24-143055?logo=nx" /></a>
  <a href="https://workers.cloudflare.com/"><img alt="Cloudflare Workers" src="https://img.shields.io/badge/Cloudflare-Workers-F38020?logo=cloudflare&logoColor=white" /></a>
  <a href="https://www.typescriptlang.org/"><img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-7-3178C6?logo=typescript&logoColor=white" /></a>
  <a href="https://excalidraw.com/"><img alt="Excalidraw" src="https://img.shields.io/badge/output-Excalidraw-6965DB" /></a>
  <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-2F855A" /></a>
</p>

---

<p align="center">
  <img src="apps/web/public/media/sketchi-card.png" alt="The Sketchi wordmark beside a hand-drawn architecture diagram Sketchi made: a Next.js app on Vercel and a GitHub webhook call an API on Cloudflare Workers, which reads Postgres and caches in Redis." width="1000" />
</p>

Sketchi works from a sentence, or from a typed spec that an agent or the CLI
writes. A model's answer is never the drawing: it is parsed into a typed
diagram, validated, laid out by code, converted to real Excalidraw elements,
and stored with a PNG. It draws flowcharts (with groups, swimlanes and
architecture zones), mindmaps, sequence diagrams, timelines, bar, line and pie
charts, state machines, Gantt charts, ER diagrams, UML class diagrams, org
charts, Venn diagrams, user journey maps, Sankey diagrams, UI wireframes and
quadrant charts; `sketchi docs TYPE` prints each one's fields and an example.

## Use it

**CLI.** Install the [`sketchi`](https://www.npmjs.com/package/sketchi) command
and turn a description into a PNG you can revise later. Generation needs no
account or API key; authoring, editing and export work offline.

```sh
curl -fsSL https://sketchi.app/install.sh | sh   # or: npm install -g sketchi
sketchi generate --prompt "Deploy with GitHub Actions, Docker and Cloudflare Workers"
```

The [CLI guide](apps/cli/README.md) covers every command, and the
[changelog](apps/cli/CHANGELOG.md) what changed.

**Agents.** Codex, Claude Code, Antigravity and OpenCode draw through the public
MCP server at `https://playground.sketchi.app/mcp`, with no login or local
browser. The [agent setup](https://sketchi.app/agents) installs the
plugin or skill for each, and the [Code Mode API](docs/mcp-tool-catalog.md) page
describes the server.

**Browser.** [playground.sketchi.app](https://playground.sketchi.app) drafts and
edits diagrams in chat, and [icons.sketchi.app](https://icons.sketchi.app) is the
icon library diagrams draw their logos from.

## How it works

```text
prompt ─▶ model candidate ─▶ typed diagram ─▶ deterministic layout ─▶ Excalidraw scene ─▶ stored artifact + PNG
                                  ▲
                       spec from the CLI or MCP
```

| Package                       | Owns                                                                    |
| ----------------------------- | ----------------------------------------------------------------------- |
| `packages/diagrams`          | family contracts, layout, readout, shared graph, build and generation    |
| `packages/cloudflare`        | the AI Gateway binding adapter, the Jev Workers AI adapter and the stateless MCP host Studio and Icons share |
| `packages/drawing` | Excalidraw conversion and real-scene validation                        |
| `tools/scenarios`             | maintained scenarios and the scenario CLI                               |
| `packages/editor-surface`     | reusable React drawing surface (Nx `editor-surface`)                    |
| `packages/icons/*`            | the icon catalog and search, community icons, and hand-drawn logos      |
| `packages/observability`      | best-effort request span export for Studio and Icons                    |
| `packages/ui`                 | Studio's shadcn primitives, and the line icons, wordmark and browser helpers the apps share |
| `packages/social-card`        | the link-preview card images Web and Icons build                        |

| App (`apps/`) | Nx project   | Serves                                                          |
| ------------- | ------------ | --------------------------------------------------------------- |
| `cli`         | `sketchi-cli` | the `sketchi` command                                          |
| `studio`      | `studio`      | playground.sketchi.app: Studio, the HTTP API and the MCP server |
| `web`         | `web`        | sketchi.app: home, docs and agent setup                         |
| `icons`       | `icons`      | icons.sketchi.app                                               |
| `editor`      | `editor`      | an internal Excalidraw workspace for checking real scenes       |

Every app except the CLI is a Cloudflare Worker. To add a family, see
[adding a diagram family](docs/diagram-families.md).

## Development

[mise](https://mise.jdx.dev/) pins Node and pnpm:

```sh
mise trust && mise install
pnpm install
pnpm dev                    # all four Worker apps
pnpm nx dev studio          # one app
```

| App    | Local URL             |
| ------ | --------------------- |
| Web    | http://127.0.0.1:6201 |
| Editor | http://127.0.0.1:6202 |
| Icons  | http://127.0.0.1:6203 |
| Studio | http://127.0.0.1:6210 |

Both commands run the [Alchemy stack](infra/README.md#local-development) with `alchemy dev`:
each app in local workerd under Vite, with hot reload, on fixed ports that fail if taken. D1,
R2 and Durable Objects are local. Web and Editor need no Cloudflare account. Icons and Studio
bind Workers AI (and Studio Browser Run) remotely, so they need `CLOUDFLARE_ACCOUNT_ID` and
`CLOUDFLARE_API_TOKEN` for the Sketchi account, e.g. in a gitignored `mise.local.toml` `[env]`
table alongside `INFISICAL_PROJECT_ID`. To make Web link to local Icons and Studio, see
[local development](infra/README.md#local-development).

`pnpm ci:local` is the gate: lint and format, typecheck with the native
TypeScript 7 compiler, build and test for every project the change
affects, plus the tooling and deploy checks. Remote CI on a pull
request is one Nx-affected typecheck. [AGENTS.md](AGENTS.md#proof) lists the
full gate required for signoff and the checks some changes add.

For optional visual review, `pnpm storybook` starts the
[diagram family gallery](tools/storybook/gallery/README.md) and
`pnpm build-storybook` builds it locally.

A CLI change that should ship gets a changeset (`pnpm changeset`); on `main`, the
version bump is prepared and merged automatically.
For `@shpitdev/sketchi` and `@shpitdev/sketchi-editor`, bump the versions by hand in the [diagrams](packages/diagrams/package.json) and [editor surface](packages/editor-surface/package.json) manifests; Changesets ignores them.
To publish, run the [`release`](.github/workflows/release.yml) workflow from `main`; it publishes only versions npm does not have yet.

Graded evals run outside this repository against the scenarios in
`tools/scenarios`. `pnpm sanity` runs three end-to-end checks
against production, staging or a preview.

## Deployment

The apps, their Cloudflare resources and custom domains are an
[Alchemy](infra/README.md) stack. A pull request that is ready for review gets preview
Workers, and a push to `main` updates staging. Production deploys only when someone runs
the [`app-production-deploy`](.github/workflows/app-production-deploy.yml) workflow from
`main`; see [preview, staging and production deployments](docs/preview-deploys.md).

## License

MIT. See [LICENSE](LICENSE).
