---
Status: 'Accepted'
Deciders: 'Sam Marshall'
Date: '2026-12-10'
# prettier-ignore
---

# Every domain owns a lazy module, worker-only deps live in a worker module, and no Nest package is used

Technical Story: [2026-11-09 Nest patterns without Nest](../../thoughts/designs/2026-11-09-nest-patterns-without-nest.md)

## Context and Problem Statement

[adr004](adr004-domain-oriented-3-tier-server-architecture.md) builds every tier by hand with `new X({ … })` and adds a `*.module.ts` only when a second consumer needs the same service instance. Nine modules exist. The rest of the graph is built inside the roots, and it has started to repeat:

- `src/server/api/services.ts` builds income, settings, cashflow and cdr inline. `src/server/inngest/functions.ts` builds receipt extraction, cdr sync, reconcile and a second `DrizzleCdrRepository`.
- The three receipts routes (`upload`, `[id]/image`, `[id]/html`) each build `ReceiptsHttpController` in their own `compose()` memo.
- The roots repeat `createRootLogger()` and repository builds 12 times.
- Env reads are spread across `functions.ts`, `receipts.module.ts` and `receipts/inbound/route.ts`.

Today's modules export bare instances built at import (`receiptsService`). Importing one builds its graph, which is why `services.ts` warns that no service may throw on a missing env var: the build loads it.

Worker-only deps (Bedrock through `~/server/aws/`, the Redbark client) are wired only in `functions.ts`. A module that imports them statically pulls the AWS SDK into the tRPC and route bundles.

NestJS was weighed as the replacement for this hand wiring:

- Every `@nestjs/*` package needs the Nest container. Guards, pipes and interceptors run only when Nest owns the request, and Next owns it here. `createApplicationContext` gives DI only. `nestjs-trpc` and the Inngest–Nest libraries need Nest's HTTP layer.
- TS 7 is not the blocker: tsgo supports `experimentalDecorators` + `emitDecoratorMetadata` (typescript-go #2343), and Next (SWC) and Vitest (Oxc) emit the metadata. The blockers are elsewhere. TS 7.0 has no compiler API, so `nest build`, the swagger CLI plugin and ts-jest break. Biome's `useImportType` safe fix turns DI imports into `import type`, which silently emits `Object` metadata, and tsgo does not catch it. Parameter decorators need Biome's `javascript.parser.unsafeParameterDecoratorsEnabled`.
- Nest 12 still uses legacy decorators, with no TC39 plan (nestjs#11414).

Where is each domain's object graph built, how do worker-only deps stay out of the web bundles, and is any Nest package worth adopting for it?

## Decision Drivers

- **One home per graph.** A domain's repositories, adapters, loggers and controllers are built in one place, once.
- **A public API per domain.** What other code may take from a domain is a short, named list, checked by a test.
- **Keep the AWS SDK out of web bundles.** The tRPC and route bundles never load Bedrock.
- **A build never fails on env.** The build imports the roots. A missing optional env var must not throw at import.
- **Keep adr004's construction.** Classes, `new X({ … })`, explicit `private readonly` fields, no container, no decorators. Unit tests keep object-literal fakes.
- **No tooling we can't keep green.** Nothing that leans on the TS compiler API, reflection metadata or a Biome fix that silently breaks it.

## Considered Options

1. **Module only on a second consumer** (adr004 today). Roots build the rest.
2. **One lazy module per domain, plus a worker module for worker-only deps.**
3. **Strictly one module per domain.** Worker-only deps live in the domain's one module.
4. **One module per service.** About 20 module files.
5. **Nest packages behind wrappers.** Nest's container (`createApplicationContext`) builds the graph; Next keeps the request. (Full Nest beside Next was already rejected as adr004 option 4.)

## Decision Outcome

Chosen option: "2. One lazy module per domain, plus a worker module for worker-only deps", because it gives each graph one home and one public API, keeps the AWS SDK in the worker bundle, keeps build-time imports from throwing, and needs no container, decorators or tooling Nest would break. See the diagram under option 2.

Specifics that bind:

- **`once()`.** `src/lib/once.ts`: `once<T>(build: () => T): () => T` builds on the first call and caches. A throw caches nothing, so the next call retries.
- **Module shape.** `<domain>.module.ts` exports `<domain>Module = once(() => ({ … }))`. The returned object is the domain's public API. Keys: `service` (the main service), other services by name (`duplicateApply`, `reconcile`), `http` (the HTTP controller), `functions` (Inngest functions), and members' `sessions` (the session reader for entry points outside tRPC). Repositories and every other adapter are built inside and never returned.
- **Worker module.** `<domain>.worker.module.ts` exists only for deps the Inngest worker alone needs (Bedrock, Redbark). Only `functions.ts` or another worker module imports it. Only a worker module imports `~/server/aws/`.
- **Controllers live with their service.** A controller is built in the module of the service it calls. Inngest controllers follow: outbox and transactions in the normal module, receipts and cdr in the worker module.
- **Loggers.** The module builds each logger as `{ domain, component }`. `component` is the tier (`service`, `http`, `trpc`, `inngest`) for the domain's main service and controllers, and the short name for any other service (`apply`, `reconcile`, `sync`, `extraction`), so it is unique within the domain.
- **Config.** Modules read `~/env` inside `once()`, never at import. Module factories never throw. A missing optional integration gives a null value and the caller decides (`redbark: null` is a logged no-op per [adr017](adr017-external-transaction-sync-via-cdr-redbark.md); `emailModule().http === null` makes the route return 500). Services, repositories and controllers never import `~/env`: values arrive as deps.
- **Roots.** `services.ts` is `services = once(() => ({ … }))` and `Services = ReturnType<typeof services>`. `functions.ts` builds its array at import, which is safe because factories never throw. A `route.ts` method is one call: `withFlush((r: Request) => receiptsModule().http.upload(r))`. The `compose()` memos go.
- **Not modules.** `db`, the `inngest` client, the better-auth instance and the logger factory belong to no domain.
- **Calls between modules.** Sync: the caller types the dep as `Pick<OtherService, …>`. It may `import type` from any file of the other domain but its `*.schema.ts` and `*.repository.ts`: types erase, so there is no runtime link (`receipts.http.controller.ts` types its `sessions` dep from `auth/session-reader.ts`). Async: an outbox event in the same transaction as the write ([adr002](adr002-canonical-postgres-store-transactional-outbox.md)). Never another domain's repository, schema or tables ([adr022](adr022-cross-domain-data-through-the-owning-service.md)). No event bus, no mediator.
- **Enforcement.** `src/server/architecture.test.ts` gains: only roots (`services.ts`, `functions.ts`, `route.ts`, `*.module.ts`) import a module; tiers never import `~/env`; only `functions.ts` or a worker module imports a worker module; only a worker module imports `~/server/aws/`; a value import from another domain goes only through its `*.module.ts`, and nothing imports another domain's `*.schema.ts` or `*.repository.ts` (schema-to-schema foreign keys excepted, per adr022). Two value imports skip the module: the better-auth instance (`~/server/auth`, `~/server/auth/server`, and its browser client `~/server/auth/client`, which `src/components/` sign-in and sign-out import), and `root.ts` merging each domain's `*.trpc.controller`. Every domain has a `*.module.ts`. Biome `suspicious/noImportCycles` is on. A domain is any `src/server/<x>/` folder holding a `*.service.ts`, so a domain that skips its module is still guarded, and fails the module rule.
- **Tests.** Unit tests are unchanged. Module factories take no `overrides` argument. `route.test.ts` mocks the module, not the tier classes. A new `src/server/modules.smoke.test.ts` calls every module factory, `services()` and `functions`, asserts each builds and returns its keys, and checks the `functions` ids against `registry-golden.test.ts`. It never queries. It runs twice: with an empty env (every optional integration `null`) and with every optional integration set to well-formed fakes, so both branches build. Keys an SDK parses in its constructor get a format check in `src/env.ts`, so a malformed key fails at startup, not inside a factory.
- **Rollout.** A first PR adds `once()`, the rules, `noImportCycles`, the smoke test and a shrink-only `TODO` of every unmigrated file. Then one PR per domain, leaves first; each deletes its `TODO` lines. _(Done: cashflow was last, and the empty `TODO` list was deleted.)_

### Positive Consequences

- **The duplication goes.** Each `DrizzleCdrRepository` / `DrizzleTransactionsRepository` build sits in its domain's module and worker module, not in a root. A worker module builds its own repository because modules never return one. The three receipts routes share one `ReceiptsHttpController`, and the 12 repeated logger and repository builds collapse into their modules.
- **A domain's API is one object.** `receiptsModule()` lists what other code may use; the rest is private by construction and by test.
- **Web bundles stay light.** The AWS SDK is reachable only from worker modules, and a rule fails the build if that slips.
- **Builds stop depending on env at import.** Nothing is built until first use, and `functions.ts`'s eager build is safe because factories never throw.
- **One answer for "where is X built?"** — its domain's module, or its worker module if only the worker needs it.
- **No new tooling risk.** No decorators, no reflection metadata, no compiler-API plugin.

### Negative Consequences

- **A module file even for one consumer.** Small domains (settings, income) gain a file that adr004 said to skip. Accepted for one rule everywhere.
- **Two module kinds per domain to choose between.** The rule catches the AWS SDK only; any other heavy worker-only dep needs review to land in the worker module.
- **"Factories never throw" is a convention.** Only the smoke test checks it, and only for the env it runs with.
- **Log `component` values change.** The three receipts routes share `component: "http"` instead of `upload-route`, `image-route` and `html-route`; span names and Next's route span tell them apart. Receipt extraction moves from `service` to `extraction`. The inbound email controller moves from `controller` to `http`. Saved PostHog filters on the old values need updating.
- **Hand wiring stays.** Constructor changes still ripple into module files. Revisit a convention-based container only if that churn hurts.
- **Two shapes coexist during rollout.** The `TODO` list tracks them until the last domain migrates. _(Over: every domain has its module.)_

## Pros and Cons of the Options

### 1. Module only on a second consumer (adr004 today)

- Good, because no file exists until it is needed.
- Bad, because roots fill with builds, and the same repository or controller gets built twice (`DrizzleCdrRepository`, `ReceiptsHttpController`).
- Bad, because a domain has no public API: roots import its repositories and services directly.
- Bad, because env reads spread across roots and modules.

### 2. One lazy module per domain, plus a worker module — chosen

```mermaid
flowchart LR
  services["services.ts<br/>(tRPC root)"] --> rm["receiptsModule()"]
  route["route.ts<br/>(HTTP root)"] --> rm
  functions["functions.ts<br/>(Inngest root)"] --> rwm["receiptsWorkerModule()"]
  functions --> om["outboxModule()"]
  rwm --> aws["~/server/aws (Bedrock)"]
  rwm --> rm
  rm --> om
  rm --> mm["membersModule()"]
```

| Pros | Cons |
| --- | --- |
| One home and one public API per domain | A file per domain, even with one consumer |
| AWS SDK stays out of web bundles, checked by a rule | A second module kind to choose between |
| Lazy `once()` keeps build-time imports safe | "Never throw" is a convention, checked by a smoke test |
| Same construction as adr004; tests unchanged | Hand wiring stays |

### 3. Strictly one module per domain

- Good, because one file per domain and no second kind to choose.
- Bad, because a static import of Bedrock in `receipts.module.ts` puts the AWS SDK in the tRPC and route bundles. Avoiding that needs dynamic imports inside the module, which turn every factory async.

### 4. One module per service

- Good, because each module is tiny and maps to one class.
- Bad, because about 20 files, and a domain's API is spread across several of them.
- Bad, because it groups by class, not by domain. The industry check (Spring Modulith, NestJS clean architecture, .NET modular monolith, Pure DI) agrees on one module per domain.

### 5. Nest packages behind wrappers

- Good, because the graph resolves itself and the module vocabulary is first-class.
- Bad, because `createApplicationContext` gives DI only: guards, pipes and interceptors need Nest to own the request, and Next owns it.
- Bad, because decorators bring reflection metadata that Biome's `useImportType` fix silently breaks, and need `unsafeParameterDecoratorsEnabled`.
- Bad, because TS 7.0 has no compiler API, so `nest build`, the swagger plugin and ts-jest break.
- Bad, because Nest 12 is still on legacy decorators with no TC39 plan.

## Links

- Refines: [adr004](adr004-domain-oriented-3-tier-server-architecture.md) — replaces "add a module only when a second consumer needs it" with a module per domain; construction rules unchanged
- Refines: [adr021](adr021-trpc-router-is-the-controller-tier.md) — `services.ts` becomes a lazy `once()` root built from each domain's module
- Related: [adr022](adr022-cross-domain-data-through-the-owning-service.md) — the import rules this extends to modules
- Related: [adr002](adr002-canonical-postgres-store-transactional-outbox.md) — async calls between modules go through the outbox
- Related: [adr014](adr014-bedrock-via-vercel-oidc.md) — Bedrock is wired only in worker modules
- Related: [adr017](adr017-external-transaction-sync-via-cdr-redbark.md) — an unset Redbark key stays a logged no-op
- Design: [2026-11-09 Nest patterns without Nest](../../thoughts/designs/2026-11-09-nest-patterns-without-nest.md)
- Sources: [Seemann, Composition Root](https://blog.ploeh.dk/2011/07/28/CompositionRoot/), [Seemann, Pure DI](https://blog.ploeh.dk/2014/06/10/pure-di/), [Stemmler, coding without a DI container](https://khalilstemmler.com/articles/software-design-architecture/coding-without-di-container), [Jovanović, modular monolith step by step](https://milanjovanovic.tech/blog/build-modular-monolith-dotnet-step-by-step), [nestjs#11414](https://github.com/nestjs/nest/issues/11414)
