# Effect conventions

Effect v4 owns application data, algorithms for which it supplies an implementation,
state, workflows, I/O, concurrency, persistence and observability throughout Sketchi.
Domain, renderer, React and tooling packages may all import Effect. Use its synchronous
data and collection APIs for synchronous work; ordinary arithmetic does not need a
runtime. Keep Sketchi's geometry and rendering algorithms where upstream has no
replacement.

The workspace catalog pins the synchronized runtime line. Compiler and lint tools have
independent versions: check the [`effect-tsgo` runner's supported versions](https://github.com/Effect-TS/tsgo#supported-package-versions)
before upgrading `@effect/tsgo`, `@typescript/native`, Oxlint, `@oxlint/plugins` or
`oxlint-tsgolint`, then run `pnpm toolchain:verify`. Do not run `effect-tsgo patch`; the
runners load the compiler and Oxlint binding directly. TypeScript 6 stays installed because
Nx uses its compiler APIs (`createProgram`, reference sync), which the TypeScript 7 package
does not expose; it is not a second typecheck. Experimental or unstable
status alone is not a reason to reject a supported API. Use current package exports;
there is no special adapter directory for API maturity.

Most model training data predates v4. For the v4 API, read the guide that ships with
Effect, `node_modules/effect/AGENTS.md`, and its runnable examples under
`node_modules/effect/ai-docs/src/`. Where they differ from this file, this file wins.

## Services and runtime ownership

- Public and nontrivial service operations use `Effect.fn` with stable dotted names.
  External capabilities are explicit `Context.Service` contracts supplied through layers.
- Business operations return Effect. Compose layers at an application, test or resource
  boundary, not inside business methods. Do not retain a parallel Promise implementation.
- Node entrypoints use `NodeRuntime.runMain`; Worker handlers and browser integrations
  use a lifecycle-owned runtime. A required native callback belongs in a small adapter
  with a concrete reason. Module imports must not start I/O, timers or a shared request
  runtime. Review cancellation, request isolation and finalization at that boundary.
- Every browser app is an Effect UI app. Its components, commands and services own
  application state and workflows; its `Router` owns navigation and server rendering.
  React stays in the published `DrawingEditor` and in Storybook: foreign renderer
  synchronization stays in one reviewed adapter, and direct React effect hooks still
  require a local reason.
- Foreign calls propagate cancellation when supported. Use scoped process/resource
  services and upstream concurrency, cache and schedule primitives. Keep only the host
  integration upstream cannot provide; an Effect wrapper alone is not a conversion.

## Contracts, failures and tests

- Model ordinary records with `Schema.Struct` and a same-name interface. Use current
  tagged error constructors for expected failures. Do not assert plain objects into
  Schema class instances or erase error/requirement types to silence diagnostics.
- Decode unknown boundaries effectfully in server and asynchronous workflows. A
  deliberate synchronous domain decoder or trusted constructor is local and reasoned;
  it is not an exemption for every schema call in a package.
- Interruption is cancellation, distinct from expected failure and defects. Retry only
  known transient, safely repeatable operations, with bounded schedules and concurrency.
- Use `@effect/vitest`, explicit test layers and `TestClock` from `effect/testing` for
  Effect workflows. Test useful outcomes, including interruption, ownership, resource
  cleanup and persistence races. Preserve existing user data and wire contracts.
- Domain/family conversions retain deterministic geometry, rendering and cost proof.
  A test of framework behavior, emitted scaffolding, source spelling or a syntax count
  does not replace an application invariant.

## Diagnostics

`pnpm ci:local` fails on correctness and Effect boundary errors. The native
compiler applies `tsconfig.effect.json` across projects. Oxlint also checks raw
fetch, timers, Promise construction and Node built-in imports so scripts outside
the TypeScript reference graph are covered. Inside-Effect variants are errors too.

Collection and string preferences, `async` declaration shape, and standalone
synchronous JSON preferences remain advisory outside existing stricter files.
Pure layout and geometry retain their collection and string style exemptions,
not exemptions from correctness or I/O checks. API maturity is not a failure.

Tests, build scripts and configs, and Node programs have exemption scopes, each configured
once with its reason in `tsconfig.effect.json` and `.oxlintrc.json`. Elsewhere, use
`@effect-diagnostics-next-line rule:off` for a necessary host call
or deliberate synchronous boundary, and `oxlint-disable-next-line
no-restricted-imports` for a real Node I/O module in a Node program. When one
reason repeats in a file, state it once with a file-level
`@effect-diagnostics rule:off`. The reason must name the contract or operation,
not the package or syntax. Do not disable a rule across
an app or substitute an exception for a needed correctness fix. Existing Nx dependency boundaries, Promise misuse checks,
Zod restrictions and React synchronization restrictions remain enforced.

Upstream diagnostics are not a census of Promise syntax. Assigned `Promise.resolve`
and `.then` calls and outer runtime runners can escape those diagnostics. Review
whether those operations have an actual host owner; prove lifecycle behavior with
relevant application tests. Nx isolates dependencies; it does not prove that a runtime
invocation inside a permitted package has the right owner.

## Observability

Reusable operations have stable span names. Logs carry bounded metadata, while
intentional prompt/model/body content belongs in span attributes using the existing
content policy and redaction boundary. Never record credentials. Correlation uses
`withTelemetryCorrelation`; request, run, attempt, scenario, project and artifact IDs
join retained events but are not metric attributes.

Preserve the existing Pipeline row/content/cause format, correlation and request-end
flush behavior. Verify emitted, retained and queryable evidence
separately; configuring telemetry is not proof that a request was recorded.
