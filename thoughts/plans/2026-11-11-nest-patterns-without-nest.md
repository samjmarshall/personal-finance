---
date: 2026-11-11
design: thoughts/designs/2026-11-09-nest-patterns-without-nest.md
adrs: [adr033]
status: Done
---
# Nest patterns without Nest Implementation Plan

## Context

`src/server/` is a hand-wired 3-tier (adr004). Its wiring has started to repeat: roots build
repositories and loggers inline, three receipts routes each build the same controller, error →
transport mapping lives in two places (HTTP never maps `ConflictError`), and four routes skip
`withFlush`. We copy three Nest ideas without any Nest package: one exception-filter-style error
map per transport, `withFlush` on every route (the interceptor), and one lazy module per domain
(adr033).

## Current State

- **Errors.** `NotFoundError` / `ConflictError` / `InvalidInputError` are three unrelated
  `Error` subclasses (`src/server/errors/domain-errors.ts:4-23`). tRPC maps them by an
  `instanceof` chain (`src/server/api/trpc.ts:153-168`, `mappedError` at `:170-177`). HTTP maps
  only `UploadUnauthorizedError` → 401 and `InvalidInputError` → 400
  (`src/server/receipts/receipts.http.controller.ts:39-47`); image/html check `NotFoundError`
  by hand (`:141`, `:167`). `UploadUnauthorizedError` lives in
  `src/server/receipts/receipts.service.ts:50-54`, thrown at `:310`.
- **Routes without `withFlush`.** `src/app/api/receipts/[id]/image/route.ts:23-28`,
  `src/app/api/receipts/[id]/html/route.ts:24-29`, `src/app/api/health/route.ts:14-33`,
  `src/app/api/auth/[...all]/route.ts:5` (destructured export). `src/app/api/trpc/[trpc]/route.ts:46-59`
  wraps once, then re-exports `{ handler as GET, handler as POST }`. `src/app/api/inngest/route.ts:13-17`
  already has the target shape.
- **Modules.** Nine `*.module.ts` files export bare instances built at import
  (`src/server/outbox/outbox.module.ts:11`, `src/server/receipts/receipts.module.ts:16-26`, …).
  `receipts.module.ts:2,22-25` reads `~/env` at import. cashflow, cdr, email, income and settings
  have no module.
- **Roots.** `src/server/api/services.ts:18-50` builds income, settings, cashflow and cdr inline;
  `:26-27` warns "no service may throw on a missing env var". `src/server/inngest/functions.ts:30-90`
  builds receipt extraction, cdr sync, reconcile, a second `DrizzleCdrRepository` (`:57`), and binds
  Bedrock (`:2,41,66`). The three receipts routes each have a `compose()` memo
  (`upload/route.ts:9-22`, `image/route.ts:8-21`, `html/route.ts:9-22`); the inbound route has
  its own (`src/app/api/receipts/inbound/route.ts:23-43`) and reads env (`:49-50`).
- **Context.** `createTRPCContext` attaches `services` (`src/server/api/context.ts:1,18`);
  `src/server/api/test-caller.ts:4,11` types fakes from `Services`.
- **Enforcement.** `src/server/architecture.test.ts` has rules 1–6 (`:9-16`), roots
  (`:27-30`), `EXEMPT` (`:32-37`), an empty shrink-only `TODO` (`:40`), `isCompositionRoot`
  (`:62-65`), rule 2 (`:88-94`) and its unit case (`:247-251`). Biome 2.6.4 is installed;
  `biome.jsonc:44-73` sets no `suspicious` rules. `suspicious.noImportCycles` exists in its schema.
- **Env.** `src/env.ts:136` `RESEND_WEBHOOK_SECRET: requiredInProd(z.string())`. Vitest sets
  `SKIP_ENV_VALIDATION=1` and `unstubEnvs: true` (`vitest.config.ts:10,13`).
- **Spike (2026-11-11).** Under the empty test env, importing the real
  `~/server/auth/session-reader`, `services` and `functions` throws nothing, and
  `functions.map((fn) => fn.id())` gives the bare ids pinned in
  `src/server/inngest/registry-golden.test.ts:46-78`.
- **Docs.** adr033 is `Proposed` (`docs/adr/adr033-…-no-nest.md:2`). The working tree already
  has adr004's "Replaced by adr033" tag on its module bullet (`docs/adr/adr004-…md:68`) and its
  Links line (`:162`), not yet committed. No Terraform under `infrastructure/` keys on the log
  `component` values this plan renames.

## Desired End State

- `DomainError` with `kind` is the base of the four domain errors. `Record<DomainErrorKind, …>`
  maps exist for tRPC (`trpc.ts`) and HTTP (`src/server/errors/http-status.ts`). A new kind fails
  `make check` until both maps cover it. HTTP answers 409 for `ConflictError`.
- Every method exported from `src/app/api/**/route.ts` is `export const <METHOD> = withFlush(…)`,
  checked by rule 7.
- Every domain has `<domain>.module.ts` exporting `<domain>Module = once(() => ({ … }))`, except
  auth, whose module is `members.module.ts` / `membersModule` (members stay in `auth/`, Out of
  Scope). The transactions, receipts and cdr domains also have a `*.worker.module.ts`.
  `services.ts` is `once(() => ({ … }))` built only from module calls. `functions.ts` is four
  spreads of module `functions`.
- Each receipts route method (upload, image, html) is one module call. The inbound route reads
  `emailModule().http` and, when it is `null`, logs `email.route.unconfigured` and answers 500.
  The library and infra routes (auth, trpc, inngest, health) keep their own handlers inside
  `withFlush`. No `compose()` memo remains.
- `architecture.test.ts` enforces rules 1, 3–12 with an empty `TODO`. Biome
  `suspicious.noImportCycles` is on.
- `src/server/modules.smoke.test.ts` builds every module, `services()` and `functions` under an
  empty env and under a fake-integrations env.
- adr033 is `Accepted`; `.claude/rules/server-architecture.md` and
  `.claude/rules/bedrock-invocation.md` describe the module rule.

## Out of Scope

- A guard, a pipe, a full filter (shared HTTP error body / log level / span), a bigger interceptor,
  a DI container, any `@nestjs/*` package, `<domain>.contracts.ts`, events-first calls (design
  "When to revisit").
- Moving members out of `src/server/auth/`.
- Per-route HTTP error bodies (they stay as they are), and the four non-domain errors
  (`ReceiptTooLargeError`, `RedisUnavailableError`, `RedbarkRetryableError`, `CdrSyncError`).
- Any FROZEN identifier: event names, Inngest function ids, triggers, concurrency keys.
- A `once()` reset helper and an `overrides` argument on module factories.

## Approach

Three tracks of small PRs (design decision 12). Phases 1 and 2 are independent and can land in
either order. Phase 3 lays the groundwork: `once()`, the new architecture rules with every current
gap listed in `TODO`, `noImportCycles`, and the smoke test, which acts as the characterization net
for the migrations. Phases 4–9 migrate one domain per PR, leaves first. Each one adds its module
to the smoke test and deletes its `TODO` lines, so the last leaves `TODO` empty. A worker module
builds its own repository, because a module never returns one. Repositories are stateless, so the
second build is cheap.

Line anchors in Phase 7 are as of Phase 6 (`d3b6e82`); Phases 6, 8 and 9 as of Phase 5
(`eb1d04b`); earlier phases' as of Phase 3 (`ea4746e`). Where an earlier phase edits the same file first, the step also names the
code, so it survives the drift. Re-pin lines with `/iterate-plan` at the start of each phase.

## Phase 1: Errors — `DomainError` + `kind`, one map per transport

### Changes

- `src/server/errors/domain-errors.ts` — add
  `type DomainErrorKind = "not_found" | "conflict" | "invalid_input" | "unauthorized"` and
  `abstract class DomainError extends Error` with `abstract readonly kind: DomainErrorKind` and
  constructor `(message, options?: { cause?: unknown })`. `NotFoundError`, `ConflictError`,
  `InvalidInputError` extend it with `readonly kind = "…" as const`. Each keeps its literal
  `this.name`, because minified class names can't be trusted. Add `UnauthorizedError` (kind
  `unauthorized`). Constructors stay `(message, { cause })`, so throw sites don't change.
- `src/server/errors/domain-errors.test.ts` — add `UnauthorizedError` to the `describe.each`.
  Assert each is `instanceof DomainError` and carries its `kind`.
- `src/server/errors/http-status.ts` — new.
  `const HTTP_STATUS: Record<DomainErrorKind, number> = { not_found: 404, conflict: 409, invalid_input: 400, unauthorized: 401 }`
  and `httpStatusFor(error: unknown): number | undefined`, which returns `undefined` for anything
  that isn't a `DomainError`. Imports nothing from tRPC.
- `src/server/errors/http-status.test.ts` — one case per kind. `undefined` for a plain `Error`
  and for a thrown non-`Error`.
- `src/server/api/trpc.ts:153-168` — replace the `instanceof` chain with
  `const TRPC_CODE: Record<DomainErrorKind, TRPCError["code"]> = { not_found: "NOT_FOUND", conflict: "CONFLICT", invalid_input: "BAD_REQUEST", unauthorized: "UNAUTHORIZED" }`
  and `if (cause instanceof DomainError) throw mappedError(TRPC_CODE[cause.kind], cause)`. Keep
  the `INTERNAL_SERVER_ERROR`-only guard (`:156`) and `mappedError`'s stack copy (`:170-177`).
- `src/server/api/trpc.test.ts` — the existing "error mapping" cases (`:232-320`) are the
  characterization net; run them green before the edit. Add "maps an UnauthorizedError to
  UNAUTHORIZED, keeping its message and cause".
- `src/server/receipts/receipts.service.ts:48-54,310` — delete `UploadUnauthorizedError`. Throw
  `new UnauthorizedError("Unauthorized")`, and move the "a class survives Blob's passthrough"
  comment to the throw site.
- `src/server/receipts/receipts.service.test.ts:33,867` — expect `UnauthorizedError`.
- `src/server/receipts/receipts.http.controller.ts`:
  - `:39-47` `failureStatus` returns `httpStatusFor(error) ?? (type === "blob.upload-completed" ? 400 : 500)`
    as `number`.
  - `:141,167` become `if (httpStatusFor(error) === 404) return notFound()`.
  - In the upload catch (`:224-262`): 401 logs a warn and leaves the span clean; any other
    status `< 500` calls `failSpan` and logs a warn; `>= 500` calls `failSpan` and logs an error.
    The body shows `error.message` when `status < 500`, otherwise "Upload failed".
  - Drop the `UploadUnauthorizedError` import (`:11-14`).
- `src/server/receipts/receipts.http.controller.test.ts` — the existing upload status cases
  (`:416-500`) are the characterization net. Switch `:29,90` to `UnauthorizedError`. Add "409s a
  ConflictError from the mint with a warn log and an errored span".
- `.claude/rules/server-architecture.md:109-125` (Errors) — `DomainError` + `kind`; the two maps
  and where they live; `UnauthorizedError`; "a new kind fails the typecheck until both maps cover
  it"; the four errors that are not domain errors. Replace the `instanceof` mapping bullet
  (`:119-121`).

### Success

- [x] `make check` passes
- [x] `make test` passes
- [x] Adding a fifth `DomainErrorKind` member locally fails `make check` in both `trpc.ts` and
      `http-status.ts` (try it, then revert)
- [x] `grep -rn UploadUnauthorizedError src` finds nothing
- [x] `grep -rn "@trpc" src/server/errors` finds nothing

## Phase 2: Interceptor — `withFlush` on every route (rule 7)

### Changes

- `src/server/architecture.test.ts` — add rule 7, "a route method is not wrapped in `withFlush`".
  - Scan every `globSync("src/app/api/**/route.ts")`, health included. `EXEMPT` (`:32-37`) waives
    only the import rules, so rule 7 does not consult it.
  - Methods: `GET|HEAD|POST|PUT|DELETE|PATCH|OPTIONS`.
  - Flag `export (async )?function <M>`, a destructured `export const { …<M>… } =`, any
    `export { … <M> … }` (incl. `x as <M>` and `… from`), and `export const <M> =` not followed
    by `withFlush(`.
  - Report as `{ rule: 7, file, line, specifier: <M> }`.
  - Unit cases: allows `export const GET = withFlush(handlers.GET);`. Flags
    `export async function GET()`, `export const { GET, POST } = toNextJsHandler(x);`,
    `export { handler as GET };` and `export const POST = handler;`. Ignores
    `export const maxDuration = 300;`.
- `src/app/api/receipts/[id]/image/route.ts:23-28` and
  `src/app/api/receipts/[id]/html/route.ts:24-29` — use
  `export const GET = withFlush(async (request: Request, ctx: { params: Promise<{ id: string }> }) => compose().image(request, (await ctx.params).id))`
  (`.html` for html).
- `src/app/api/receipts/[id]/image/route.test.ts`, `src/app/api/receipts/[id]/html/route.test.ts` —
  mock `~/server/observability/sdk/flush` with `flush.fake` as `upload/route.test.ts:8-11` does,
  and assert `flushAfterResponse` runs once per request.
- `src/app/api/health/route.ts:14-33` — use `export const GET = withFlush(async (): Promise<Response> => { … })`.
  `await connection()` stays first inside, outside the `try`. `after()` doesn't make a route
  dynamic (`node_modules/next/dist/docs/01-app/03-api-reference/04-functions/after.md:40`), so
  `connection()` is still what keeps it from prerendering.
- `src/app/api/health/route.test.ts` — add the flush mock and assert one flush per call.
- `src/app/api/auth/[...all]/route.ts:5` — use `const handlers = toNextJsHandler(auth.handler)`;
  `export const GET = withFlush(handlers.GET)`; `export const POST = withFlush(handlers.POST)`, as
  `src/app/api/inngest/route.ts:13-17` does.
- `src/app/api/trpc/[trpc]/route.ts:46-59` — `handler` is the unwrapped
  `(req: NextRequest) => fetchRequestHandler(…)`. Add `export const GET = withFlush(handler)` and
  `export const POST = withFlush(handler)`, and delete the re-export.
- `.claude/rules/server-architecture.md:83-88` — every route method is `export const <M> = withFlush(…)`
  (rule 7).

### Success

- [x] `make check` passes
- [x] `make test` passes
- [x] `make build` passes, and its route table still lists `/api/health` as dynamic (ƒ)
- [x] Rule 7 reports no violations, and `TODO` stays empty
- [x] `/security-review` (touches `src/app/api/auth/**`)

## Phase 3: Module groundwork — `once()`, rules 8–12, smoke test, docs

### Changes

- `src/lib/once.ts` — new. `once<T>(build: () => T): () => T` builds on the first call and
  returns the cached value after that. It never calls `build` at definition. A throw caches
  nothing.
- `src/lib/once.test.ts` — tests that `build` is never called at definition, runs once across
  calls and returns the same reference, and that after a throw the next call builds again.
- `src/server/api/services.ts` — becomes `export const services = once(() => { … })` with a block
  body: `const income` / `const settings` are built once inside, then shared by the `cashflow`,
  `income` and `settings` keys (today `:18-24,35-36,44-46`), and it returns the same 11 keys. Plus
  `export type Services = ReturnType<typeof services>`. Replace the `:26-27` comment with "Built on
  first use; module factories never throw (adr033)".
- `src/server/api/context.ts:18` — `services: services()`. `test-caller.ts:4,11` needs no change
  (it derives from `Services`).
- `src/server/architecture.test.ts` — implements adr033's enforcement:
  - `DOMAINS` = folders of `globSync("src/server/*/*.service.ts")`, asserted to equal the 13
    domains (allowed-senders, auth, balances, cashflow, categories, cdr, email, expenses, income,
    outbox, receipts, settings, transactions).
  - Delete rule 2 (`:88-94`). Rule 11 covers it. Convert its unit case (`:247-251`) to rule 11.
    `functions.ts` → `outbox.repository` is now `[11]`.
  - Rule 5 keeps `isCompositionRoot` (`:62-65`): `services.ts`, `functions.ts`, `route.ts`,
    `*.module.ts`.
  - Rule 8: a `*.service.ts` / `*.repository.ts` / `*.controller.ts` imports `src/env`.
  - Rule 9: a target ending `.worker.module` imported by anything but
    `src/server/inngest/functions.ts` or another `*.worker.module.ts`. Checked before rule 5.
  - Rule 10: a target under `src/server/aws/` imported from outside `*.worker.module.ts` and
    outside `src/server/aws/` itself.
  - Rule 11: the target sits in a domain other than the file's own, and one of these holds:
    - it is a `*.schema` / `*.repository`, imported in any form;
    - it is a value import of anything but that domain's `*.module`.

    Only `import type …` is allowed. A named list where every binding is `type` counts as a
    value import: `verbatimModuleSyntax` (`tsconfig.json:11`) keeps it as `import {} from …`,
    so the file still loads. No such import exists in `src` today. Dynamic `import()` and
    `export … from` count as value imports. Exceptions: target
    `src/server/auth` or `src/server/auth/server` (the better-auth instance); file
    `src/server/api/root.ts` → `*.trpc.controller`. `db/index.ts` and `*.schema.ts` files are
    already outside the scan (`:183-189`). Checked last, so existing rule numbers keep their keys.

    `SPECIFIER` (`:45`) sees only the module path, so `ruleBroken` can't tell `import type`
    from a value import. Add a `TYPE_IMPORT` regex (`import type … from "…"`, multi-line lists
    included) and pass `ruleBroken` a `typeOnly` flag: true when a `SPECIFIER` match's offset
    falls inside a `TYPE_IMPORT` match. Rules 1–10 ignore the flag.
  - Rule 12: a `DOMAINS` folder with no non-worker `*.module.ts`. Report as
    `{ rule: 12, file: "src/server/<d>", line: 0, specifier: "*.module.ts" }`.
  - Unit cases per rule:
    - Rule 8: `x.service.ts` → `~/env` gives `[8]`; `x.module.ts` gives `[]`.
    - Rule 9: `services.ts` and `receipts.module.ts` → a worker module give `[9]`;
      `functions.ts` and `cdr.worker.module.ts` → a worker module give `[]`.
    - Rule 10: `functions.ts` → `~/server/aws/bedrock` gives `[10]`; a worker module or
      `src/server/aws/bedrock.ts` → `./credentials` gives `[]`.
    - Rule 11, allowed: `import type` from another domain's service; a
      route → `*.module`; `root.ts` → `*.trpc.controller`; a page → `~/server/auth/server`;
      an infra target (`~/server/blob-store/blob-store`).
    - Rule 11, flagged: a value import of another domain's service; `{ type A, type B }` from
      another domain's service; `import type` of another domain's repository.
  - Rename the describe to `architecture (adr022, adr033)`, and add rules 7–12 to `RULES`.
  - `TODO` gets every live violation. Rule 8 and rule 9 have none today. The expected list:
    - `10 src/server/inngest/functions.ts → ~/server/aws/bedrock`
    - `11 src/server/api/services.ts →` `~/server/cdr/cdr.repository`, `~/server/cdr/cdr.service`,
      `~/server/income/income.repository`, `~/server/income/income.service`,
      `~/server/settings/settings.repository`, `~/server/settings/settings.service`,
      `~/server/cashflow/cashflow.service`
    - `11 src/server/inngest/functions.ts →` `~/server/cdr/cdr.repository`,
      `~/server/cdr/cdr-sync.service`, `~/server/cdr/cdr.inngest.controller`,
      `~/server/cdr/cdr.redbark`, `~/server/outbox/outbox.inngest.controller`,
      `~/server/receipts/receipt-extraction.repository`,
      `~/server/receipts/receipt-extraction.service`,
      `~/server/receipts/receipts.inngest.controller`,
      `~/server/transactions/transactions.repository`,
      `~/server/transactions/transaction-reconcile.service`,
      `~/server/transactions/transactions.inngest.controller`
    - `11 src/app/api/receipts/{upload,[id]/image,[id]/html}/route.ts →`
      `~/server/auth/session-reader`, `~/server/receipts/receipts.http.controller`
    - `11 src/app/api/receipts/inbound/route.ts →` `~/server/email/email.http.controller`,
      `~/server/email/email.mailbox`, `~/server/email/email.service`
    - `12 src/server/{cashflow,cdr,email,income,settings} → *.module.ts`

    If the test finds a different set, the test is the source of truth: list what it reports.
- `biome.jsonc:44-73` — add `"suspicious": { "noImportCycles": "error" }` under `linter.rules`.
- `src/server/modules.smoke.test.ts` — new.
  - A `MODULES` table of `[name, () => import(…).then((m) => m.xModule), expectedKeys]`, empty in
    this phase; each later phase adds rows.
  - `describe.each` over two envs:
    - **empty**: `vi.stubEnv(name, undefined)` for every integration var, so a shell export
      can't fill the "empty" env. Under `SKIP_ENV_VALIDATION` every value is then `undefined`.
    - **integrations set**: `vi.stubEnv` for `REDBARK_API_KEY`, `REDBARK_API_URL`,
      `RESEND_API_KEY` (`re_test`), `RESEND_WEBHOOK_SECRET` (`whsec_dGVzdA==`) and
      `BLOB_PATH_PREFIX`.
  - `beforeEach` calls `vi.resetModules()`, then a dynamic import, because `~/env` is read at import.
  - Per env, assert:
    - each module factory builds without throwing and returns exactly its keys;
    - `Object.keys(services()).sort()` equals the 11 keys;
    - `functions.map((fn) => fn.id()).sort()` equals
      `["cdr-import", "cdr-sync", "duplicate-apply", "outbox-prune", "outbox-sweep", "process-receipt"]`.
      A comment says the list mirrors `registry-golden.test.ts`. Importing from that file would
      run its tests twice.
  - Never queries.
- `docs/adr/adr033-…-no-nest.md` — untracked today; `git add` it in this PR, since code from here
  on cites it:
  - `:2` Status → `'Accepted'`.
  - Reword the `:71` positive consequence: each `DrizzleCdrRepository` / `DrizzleTransactionsRepository`
    build sits in its domain's module and worker module, not in a root. A worker module builds its
    own repository because modules never return one.
- `docs/adr/adr004-…md:68,162` — commit the working-tree "Replaced by adr033" tag and Links
  line.
- `.claude/rules/server-architecture.md`:
  - `:33` module row: a module per domain, `once()`, export keys, null for an unset optional
    integration. Add a worker-module row.
  - `:72-82` composition roots: `services = once(…)`; `functions.ts` spreads module
    `functions`; module factories never throw; tiers never import `~/env`.
  - `:83-88` route roots: one module call per method, no `compose()` memo.
  - `:168-173` tests: rules 7–12, the smoke test, `route.test.ts` mocks the module.
  - Cross-domain calls: `Pick<…>` sync, outbox async, `import type` allowed except
    schema/repository.
- `.claude/rules/bedrock-invocation.md` — add `src/server/**/*.worker.module.ts` to `paths:`
  (`:2`). Add a bullet: only `*.worker.module.ts` imports `~/server/aws/` (rule 10).

### Success

- [x] `make check` passes (incl. `noImportCycles`)
- [x] `make test` passes, the smoke test included, in both envs
- [x] `make build` passes
- [x] Each new rule's unit cases fail when its check is commented out
- [x] `/security-review` (adds `src/lib/once.ts`)

## Phase 4: Small domains — one PR per domain, in this order

Each PR follows the same steps:

- Rewrite or create `<domain>.module.ts` as `export const <domain>Module = once(() => ({ … }))`.
- Switch every caller from the bare instance to `<domain>Module().<key>`. Unmigrated modules call
  it at their own import, which is safe because factories never throw.
- Add the domain's row to `MODULES` in the smoke test.
- Delete its `TODO` lines.

### Changes

- **outbox** — `src/server/outbox/outbox.module.ts`: `service` (logger
  `{ outbox, service }`) and `functions: new OutboxInngestController({ inngest, service }).functions`.
  Callers: `receipts.module.ts:9,17`, `transactions.module.ts:4,10`,
  `duplicate-apply.module.ts:3,10`, `services.ts:12,40`, `functions.ts:14,30-33,52,57`.
  `functions.ts` spreads `...outboxModule().functions`. Clears
  `11 functions.ts → ~/server/outbox/outbox.inngest.controller`. Smoke row
  `["functions", "service"]`.
- **categories** — `categories.module.ts`: `service`. Callers: `services.ts:5,38`,
  `functions.ts:5,37`, `receipts.module.ts:6,21`, `transactions.module.ts:1,12`. Smoke `["service"]`.
- **members** — `src/server/auth/members.module.ts`: `service` and
  `sessions: new BetterAuthSessionReader()`.
  - Callers: `allowed-senders.module.ts:1,10`, `receipts.module.ts:3,18`.
  - `upload/route.ts`, `[id]/image/route.ts` and `[id]/html/route.ts` swap
    `new BetterAuthSessionReader()` for `membersModule().sessions` and drop the session-reader import.
  - Their `route.test.ts` files mock `~/server/auth/members.module` instead of
    `~/server/auth/session-reader`.
  - Clears the three `→ ~/server/auth/session-reader` lines. Smoke `["service", "sessions"]`.
- **allowed-senders** — `allowed-senders.module.ts`: `service`. Callers: `services.ts:2,29`,
  `inbound/route.ts:4,33`. `inbound/route.test.ts:20-22` mocks
  `allowedSendersModule: () => ({ service: {} })`. Smoke `["service"]`.
- **balances** — `balances.module.ts`: `service`. Callers: `services.ts:3,30,36`,
  `functions.ts:3,72`. Smoke `["service"]`.
- **expenses** — `expenses.module.ts`: `service`. Callers: `services.ts:9,33,43`,
  `receipts.module.ts:8,20`, `transactions.module.ts:3,11`. Smoke `["service"]`.
- **settings** — new `src/server/settings/settings.module.ts`: `service`. `services.ts:14-15,24-26,35,46`
  uses `settingsModule().service`. Clears `11 services.ts → settings.repository / settings.service`
  and `12 src/server/settings`. Smoke `["service"]`.
- **income** — new `src/server/income/income.module.ts`: `service`. `services.ts:10-11,21-23,34,44`
  uses `incomeModule().service`. Clears `11 services.ts → income.repository / income.service` and
  `12 src/server/income`. Smoke `["service"]`.

### Success

- [x] `make check` passes after each PR (one branch; run on the combined diff)
- [x] `make test` passes after each PR, smoke rows included (one branch; each domain's smoke row went red, then green)
- [x] None of the eight module files exports a bare instance. `grep -rn "export const .*Service = new" src/server`
      matches none of them.
- [x] `/security-review` on the members PR (touches `src/server/auth/**`) (one branch; run on the combined diff, no findings)

## Phase 5: transactions — fold in duplicate-apply, add the worker module

### Changes

- `src/server/transactions/transactions.module.ts` — rewrite:
  - One `DrizzleTransactionsRepository({ db, outbox: outboxModule().service })`.
  - `service` (`TransactionsService` over expenses/categories modules).
  - `duplicateApply` (`DuplicateApplyService`, logger `{ transactions, apply }`).
  - `functions: new TransactionsInngestController({ inngest, service: duplicateApply }).functions`.
- `src/server/transactions/duplicate-apply.module.ts` — delete.
- `src/server/transactions/transactions.worker.module.ts` — new. `reconcile`:
  `TransactionReconcileService` over its own `DrizzleTransactionsRepository`,
  `embeddingModel: bedrock.embedding(env.BEDROCK_EMBEDDING_MODEL)` read inside `once()`, and logger
  `{ transactions, reconcile }`.
- `src/server/inngest/functions.ts`:
  - Drop the four transactions imports (today `:18-21`), `transactionsRepository` (`:50-53`),
    the inline `TransactionReconcileService` build (`:64-71`) and `transactionsController`
    (`:80-83`).
  - The cdr sync takes `transactions: transactionsWorkerModule().reconcile`.
  - Spread `...transactionsModule().functions`.
- `src/server/api/services.ts` — `duplicateApply: transactionsModule().duplicateApply`,
  `transactions: transactionsModule().service`, and cashflow's `transactions` dep likewise.
- `src/server/receipts/receipts.module.ts:10,19` — `transactionsModule().service`.
- Smoke rows: transactions `["duplicateApply", "functions", "service"]`, transactions.worker
  `["reconcile"]`.
- Clears `11 functions.ts →` `transactions.repository`, `transaction-reconcile.service`,
  `transactions.inngest.controller`.
- `.claude/rules/bedrock-invocation.md` — the embedding model is bound in
  `transactions.worker.module.ts`.

### Success

- [x] `make check` passes
- [x] `make test` passes (`registry-golden.test.ts` unchanged and green)
- [x] `make build` passes
- [x] `transactions.worker.module.ts` is imported only by `functions.ts` (rule 9 green)

## Phase 6: receipts — module with `http`, worker module, routes become one call

### Changes

- `src/server/receipts/receipts.module.ts` — rewrite as `receiptsModule = once(() => { … })`.
  - Read `env` inside the factory (no import-time read).
  - Build `ReceiptsService` over `outboxModule()`, `membersModule()`, `transactionsModule()`,
    `expensesModule()` and `categoriesModule()`.
  - `http: new ReceiptsHttpController({ service, sessions: membersModule().sessions, logger: …{ receipts, http } })`.
- `src/server/receipts/receipts.worker.module.ts` — new.
  - `ReceiptExtractionService` (repository, `categoriesModule().service`, `VercelBlobStore`,
    `languageModel: bedrock(env.BEDROCK_RECEIPT_MODEL)`, logger `{ receipts, extraction }`,
    `errorReporter: { captureException }`).
  - Returns `functions: new ReceiptsInngestController({ inngest, service }).functions`.
- `src/app/api/receipts/upload/route.ts` — `export const POST = withFlush((request: Request) => receiptsModule().http.upload(request))`.
  Delete `compose()`.
- `src/app/api/receipts/[id]/image/route.ts`, `[id]/html/route.ts` — keep Phase 2's typed params:
  `withFlush(async (request: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> => receiptsModule().http.image(request, (await ctx.params).id))`
  (`.html`). `withFlush` is generic, so untyped params infer as `unknown` and the call fails typecheck. Delete `compose()`.
- The three `route.test.ts` — mock `~/server/receipts/receipts.module` as
  `{ receiptsModule: () => ({ http: fake }) }`. Assert delegation with the request (and id) plus
  one flush per call. Drop the controller-class mock (upload `:31`, image/html `:29`), the
  `~/server/auth/members.module` mock (upload `:15`, image/html `:13`) and the logger mock
  (upload `:21`, image/html `:19`). Keep the `sdk/flush` mock.
- `src/app/api/receipts/inbound/route.ts:11,34` — `receiptsModule().service` (until Phase 8).
  Its test's receipts mock (`route.test.ts:23`) becomes `{ receiptsModule: () => ({ service: {} }) }`.
- `src/server/api/services.ts:12,37` — `receipts: receiptsModule().service`.
- `src/server/inngest/functions.ts` — drop the receipts build (`:24-37`, its Bedrock comment
  `:28-29` with it) and the imports only it uses: `bedrock` (`:2`), `VercelBlobStore` (`:4`),
  `categoriesModule` (`:5`), `captureException` (`:11`), `DrizzleReceiptExtractionRepository`
  (`:14`), `ReceiptExtractionService` (`:15`) and `ReceiptsInngestController` (`:16`). Spread
  `...receiptsWorkerModule().functions` in place of `...receiptsController.functions` (`:59`).
  Keep `env`, `db` and `createRootLogger`: the cdr sync build (`:39-55`) still uses them
  (`env.REDBARK_*` at `:42-45`) until Phase 7.
- Smoke rows: receipts `["http", "service"]`, receipts.worker `["functions"]`.
- Clears `10 functions.ts → ~/server/aws/bedrock`, `11 functions.ts →` the three receipts
  entries, and the three routes' `→ receipts.http.controller` lines.
- `.claude/rules/bedrock-invocation.md:16` — the receipt model is bound in
  `receipts.worker.module.ts`. Reword its ban ("Don't import `~/server/aws/bedrock` anywhere
  under `src/server/receipts/`"), since that worker module sits in the folder: only
  `*.worker.module.ts` imports it (rule 10); no other receipts file does.
- `src/server/receipts/receipt-extraction.service.ts:240-241` — the comment says the provider is
  bound in "the composition root (functions.ts)". Reword it to "a worker module"; keep the
  point that this tier never touches the env or Bedrock.
- `docs/adr/adr014-bedrock-via-vercel-oidc.md:20` and
  `docs/adr/adr004-domain-oriented-3-tier-server-architecture.md:80` both say Bedrock is bound
  only in `functions.ts`. Both ADRs are Accepted, so don't rewrite the sentence. Append an italic
  note in the style of adr004:68's tag:
  ``_(Since [adr033](adr033-…md): bound in `src/server/receipts/receipts.worker.module.ts`.)_``.
- Log `component` changes, recorded in adr033:
  - `upload-route`, `image-route` and `html-route` become `http`;
  - receipt extraction moves from `service` to `extraction`.

### Success

- [x] `make check` passes
- [x] `make test` passes
- [x] `make build` passes
- [x] `grep -rn "compose()" src/app/api/receipts/upload src/app/api/receipts/\[id\]` finds nothing
- [x] Rule 10 has no `TODO` entry, and `grep -rn 'from "~/server/aws' src --include='*.ts' | grep -v test`
      lists only the two `*.worker.module.ts` files (`src/server/aws/` imports its own files
      relatively; matching on `from` skips the comments in `env.ts:34` and
      `receipt-extraction.service.ts:241`)
- [x] `grep -rn "functions.ts" .claude/rules/bedrock-invocation.md src/server/receipts` finds
      nothing, and adr014:20 and adr004:80 carry the adr033 note
- [x] Receipt upload, image view and e-receipt view work on the branch preview; `/api/receipts/upload`
      logs carry `component: "http"` (checked on local dev over the `local/<branch>` Neon branch, not a
      Vercel preview: upload 200, image 200, e-receipt html 200 with its CSP; extraction logs `component: "extraction"`)

## Phase 7: cdr — module and worker module

### Changes

- `src/server/cdr/cdr.module.ts` — new. `service: new CdrService({ repository: new DrizzleCdrRepository({ db, outbox: outboxModule().service }) })`.
- `src/server/cdr/cdr.worker.module.ts` — new.
  - `CdrSyncService` over its own `DrizzleCdrRepository`, with
    `redbark: env.REDBARK_API_KEY ? new HttpRedbarkClient({ apiKey, baseUrl: env.REDBARK_API_URL }) : null`
    (adr017 no-op), `transactions: transactionsWorkerModule().reconcile`,
    `balances: balancesModule().service` and logger `{ cdr, sync }`.
  - Returns `functions: new CdrInngestController({ inngest, service }).functions`.
- `src/server/inngest/functions.ts` — final shape:
  `export const functions = [...outboxModule().functions, ...transactionsModule().functions, ...receiptsWorkerModule().functions, ...cdrWorkerModule().functions]`
  with module imports only. Delete the cdr build (`:19-35`) and every import only it uses:
  `env`, `balancesModule`, the four cdr imports, `db` and `createRootLogger` (`:1-8`),
  `transactionsWorkerModule` (`:12`) and `./client` (`:14`). The header comment (`:16-17`)
  keeps "Worker root: Inngest reads cron/event triggers from this array." and drops the rollout-only "Migrated domains (adr033) come from their own modules, not
  built here." — once every domain is a module there is nothing left to contrast. The cdr
  unset-key comment (`:19`) moves with the build into `cdr.worker.module.ts`.
- `src/server/api/services.ts:28-33` — `cdr: cdrModule().service`. Drop the imports only the cdr
  build used: `DrizzleCdrRepository`, `CdrService`, `db` (`:6-8`) and `outboxModule` (`:11`).
- Smoke rows: cdr `["service"]`, cdr.worker `["functions"]`, appended before `MODULES` closes
  (`src/server/modules.smoke.test.ts:93`). The integrations-set env builds the Redbark client
  branch.
- Clears `11 services.ts → cdr.repository / cdr.service`, `11 functions.ts →` the four cdr
  entries, and `12 src/server/cdr` (`src/server/architecture.test.ts:59-64,69`).

### Success

- [x] `make check` passes
- [x] `make test` passes
- [x] `make build` passes
- [x] `functions.ts` imports only `*.module.ts` / `*.worker.module.ts` files (`./client` goes
      with the cdr build), and `grep -n "adr033\|Migrated" src/server/inngest/functions.ts`
      finds nothing

## Phase 8: email — module with nullable `http`

### Changes

- `src/server/email/email.module.ts` — new. `emailModule = once(() => { … })`.
  - Reads `env.RESEND_API_KEY` and `env.RESEND_WEBHOOK_SECRET` inside the factory, and returns
    `{ http: null }` when either is unset.
  - Otherwise builds one `new Resend(apiKey)` and returns `http`: an `EmailHttpController` over an
    `EmailService`.
  - The service takes `allowedSendersModule().service`, `receiptsModule().service`,
    `ResendInboundMailbox`, `VercelBlobStore({ prefix: env.BLOB_PATH_PREFIX })` and logger
    `{ email, service }`.
  - The controller logger becomes `{ email, http }`, renamed from `controller` (recorded in
    adr033).
- `src/app/api/receipts/inbound/route.ts` — delete `compose()` and the env reads (`:20-62`).
  - `POST = withFlush(async (request: Request) => { const http = emailModule().http; … })`.
  - When `http` is `null`, keep the `email.route.unconfigured` error log (logger
    `{ email, route }`) and return 500. Otherwise `return http.handle(request)`.
  - Keep `maxDuration = 60`.
- `src/app/api/receipts/inbound/route.test.ts` — mock `~/server/email/email.module` with a
  settable `http`. When it is `null`: 500, an error log, and a flush. When set: delegates the
  request, and flushes. Drop the `~/env`, `resend` and tier-class mocks.
- `src/lib/webhook-secret.ts` — new, with no imports (`env.ts` may only import such files, by
  relative path: `env.ts:6-12`). It lives in `src/lib/`, not `src/server/email/`: `env.ts`
  sits outside every domain, so a value import into the email folder that skips its module
  breaks rule 11 (`crossesDomain`, `architecture.test.ts:128-155`). Exports
  `WEBHOOK_SECRET_PATTERN = /^whsec_[A-Za-z0-9+/]{4,}={0,2}$/`. Why this shape: Resend's
  `webhooks.verify` builds a `standardwebhooks` `Webhook` on every call, which strips `whsec_`
  and decodes the rest with `@stablelib/base64`. That decoder throws on an empty body, a body
  under 4 chars, `-` / `_` or other non-base64 chars, or more than 2 trailing `=`. It does not
  need padding, so `whsec_dGVzdA` is fine (`z.base64()` would wrongly reject it). The `whsec_`
  prefix is stricter than the verifier on purpose: Resend always issues it.
- `src/lib/webhook-secret.test.ts` — new. Checks the pattern against the real
  verifier, so the two can't drift. Each row is a secret; for each, sign a payload the way Svix
  does (`node:crypto` HMAC-SHA256 over `${id}.${timestamp}.${payload}`, key =
  `Buffer.from(body, "base64")`, header `v1,<base64 sig>`, timestamp = now), then call
  `new Resend("re_test").webhooks.verify({ payload, headers, webhookSecret })`.
  - Assert the pattern's verdict equals the verifier's (verifies vs throws) on every row except
    the one marked stricter-by-design. That catches a pattern too loose (passes a secret that
    then 401s) and too strict (fails a deploy that would work).
  - Rows: `whsec_dGVzdA==` (smoke secret), `whsec_test` (test secret), `whsec_dGVzdA`
    (unpadded), `whsec_abc` and `whsec_a` (under 4), `whsec_` (empty), `whsec_ab-_`
    (url-safe chars), `whsec_dGVzdA===` (3 `=`), and `dGVzdA==` (no prefix: verifies, but the
    pattern rejects it — the one stricter-by-design row).
- `src/env.ts:136` — `RESEND_WEBHOOK_SECRET: requiredInProd(z.string().trim().regex(WEBHOOK_SECRET_PATTERN))`
  (`.trim()` so a pasted trailing newline neither fails the build nor reaches the verifier),
  imported as `./lib/webhook-secret` (relative, like `blob-prefix.ts` at `:4`). The controller
  turns a verifier throw into a silent, unlogged 401
  (`src/server/email/email.http.controller.ts:51-60`), so a secret the verifier can't decode
  must fail the build instead. A well-formed but wrong secret still only 401s. Update its JSDoc
  (`:124-129`) to say so.
- Smoke row: email `["http"]`. Assert `http` is `null` in the empty env and non-null in the
  integrations-set env.
- Clears `11 inbound/route.ts →` the three email entries, and `12 src/server/email`.

### Success

- [x] `make check` passes
- [x] `make test` passes
- [x] `make build` passes with the current `.env`
- [x] `webhook-secret.test.ts` runs every row against the real `resend` verifier, and the
      pattern and the verifier agree on every row except `dGVzdA==`
- [ ] Before merge, the Vercel `RESEND_WEBHOOK_SECRET` matches `WEBHOOK_SECRET_PATTERN` in every
      environment that sets it. It is set by hand (`infrastructure/vercel.tf:54-55`), not by Terraform, so a local build
      can't catch a bad value; a malformed one fails the deploy build. Needs you: check the value
      in the dashboard. (Validation 2026-12-15: Preview builds run with `NODE_ENV=production` too,
      so check Preview as well as Production. `.trim()` strips a pasted trailing space or
      newline first, so only the body itself has to match.)
- [x] The inbound route still 500s with `email.route.unconfigured` when either Resend key is unset
      (local dev, each key blanked in turn: 500 + error log `{ domain: email, component: route }`;
      both set: an unsigned POST 401s)
- [x] `/security-review` (touches `src/env.ts`) (no findings)

## Phase 9: cashflow — last module, empty `TODO`

### Changes

- `src/server/cashflow/cashflow.module.ts` — new. `service: new CashflowService({ transactions: transactionsModule().service, expenses: expensesModule().service, income: incomeModule().service, settings: settingsModule().service, balances: balancesModule().service })`.
- `src/server/api/services.ts` — final shape: every entry is a module call
  (`cashflow: cashflowModule().service`), with module imports only.
- Smoke row: cashflow `["service"]`.
- `src/server/architecture.test.ts:57-64` — `TODO` is `[]`.
- `.claude/rules/server-architecture.md`:
  - Delete the "Rollout (adr033)" bullet (`:98-100`) and any other rollout-only wording
    ("unmigrated", the `TODO` gaps).
  - Scope the route bullet (`:93-97`, "Each route method is one module call"): it holds for
    domain routes. The inbound route branches on a `null` `http` (log + 500), and the library
    and infra routes (auth, trpc, inngest, health) keep their own handlers inside `withFlush`.
  - The tier-map `<domain>.module.ts` row notes auth's module is `members.module.ts` /
    `membersModule`.
  - The reference implementations name `receipts.module.ts` / `receipts.worker.module.ts`.

### Success

- [x] `make check` passes
- [x] `make test` passes
- [x] `make build` passes
- [x] `TODO` in `architecture.test.ts` is empty, and every one of the 13 domains has a
      `*.module.ts` (auth's is `members.module.ts`) (validation 2026-12-15: `TODO` was deleted
      outright, with one "finds no violation" test in its place; 16 module files, 16 smoke rows)
- [x] `grep -n "Rollout\|unmigrated" .claude/rules/server-architecture.md` finds nothing
- [x] `services.ts` and `functions.ts` import only module files (plus `~/lib/once` in `services.ts`)

## References

- Design doc: `thoughts/designs/2026-11-09-nest-patterns-without-nest.md` (carries `## Related ADRs`)
- ADRs: `docs/adr/adr033-every-domain-owns-a-lazy-module-worker-deps-in-worker-modules-no-nest.md`
  (Accepted in Phase 3) — implemented by Phase 3 (groundwork, Status → Accepted) through Phase 9 (last
  domain)
- Composes with (Accepted): adr004 (3-tier construction), adr002 (outbox for async calls), adr015
  (telemetry flush), adr017 (Redbark unset = no-op), adr022 (cross-domain data through the owning
  service)
- Related: `src/server/architecture.test.ts:9-118`, `src/server/inngest/registry-golden.test.ts:28-78`,
  `src/server/observability/sdk/flush.ts:16-24`, `src/app/api/inngest/route.ts:13-17` (target route
  shape), `.claude/rules/server-architecture.md`, `.claude/rules/bedrock-invocation.md`
