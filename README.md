# hackaton-nestjs

**English** | [Português (BR)](README.pt-BR.md)

> **A study project.** A deliberately small API, built to practice and show the concepts of a modern NestJS backend in action: authentication, role-based authorization, validation, caching, CORS, rate limiting, an ORM, migrations and tests, all built with the help of an LLM (Claude Code).
> It is not a product: see [Limitations and next steps](#limitations-and-next-steps).

The domain is simple. **Admins** create hackathons. **Participants** sign up for the active ones. The system records **who joined which hackathon, and when**.

---

## Table of contents

1. [What this project demonstrates](#what-this-project-demonstrates)
2. [Stack](#stack)
3. [Architecture](#architecture)
4. [ACID and transactions](#acid-and-transactions)
5. [API](#api)
6. [Security](#security)
7. [Getting started](#getting-started)
8. [Tests](#tests)
9. [How the LLM was used](#how-the-llm-was-used)
10. [Limitations and next steps](#limitations-and-next-steps)
11. [Common problems](#common-problems)

---

## What this project demonstrates

| Concept | Where to find it |
|---|---|
| Global infrastructure modules vs. feature modules | `src/lib/*` (infrastructure) and `src/module/*` (features) |
| Dependency injection | Services receive repositories and the cache through the constructor, never through `new` |
| Cookie-based session authentication | Better Auth + `@thallesp/nestjs-better-auth` |
| Role-based access control (RBAC) | `@Roles(['ADMIN'])`, `@AllowAnonymous()`, the package's global guard |
| Global guards | `AuthGuard` (session and role) and `ArcjetGuard` (WAF and rate limit) |
| Schema validation at the edge | Zod 4 + `StandardSchemaValidationPipe` (no DTO classes or decorators) |
| Custom decorator, interceptor and exception filter | `@ResponseMessage()`, `ResponseInterceptor` and `AllExceptionsFilter`: one `{ statusCode, message, data }` envelope for successes **and** errors |
| Transactions and row locking (ACID) | `join` runs in one transaction with `SELECT … FOR SHARE`; see [ACID and transactions](#acid-and-transactions) |
| ORM with entities and relations | TypeORM: `User`, `Hackaton`, `HackatonParticipant` |
| Versioned SQL migrations | `node-pg-migrate`, with `synchronize: false` in TypeORM |
| Integrity in the database | `UNIQUE`, `CHECK`, FKs with `CASCADE` and `RESTRICT`, a native Postgres enum |
| Cache-aside with invalidation | `cache-manager`: public reads are cached, writes invalidate |
| CORS and CSRF protection | `CORS_ALLOWED_ORIGIN` feeds both CORS and Better Auth's `trustedOrigins` |
| Environment-based configuration | `@nestjs/config`, `.env.example`, fail-fast on invalid values |
| Unit tests | Vitest, next to the code, with mocks and a real in-memory cache |
| End-to-end tests | Vitest + supertest boot the real app against a real Postgres, including concurrent requests; they run in CI |

---

## Stack

| Layer | Technology | Used for |
|---|---|---|
| Runtime | Node.js 24 (tested on 24.22.3; minimum 22.22.3) | Native ESM |
| Language | TypeScript 6 | Strict typing, ESM (`import` with `.js`) |
| Framework | NestJS 12 (Express) | Modules, DI, guards, pipes, interceptors |
| Database | PostgreSQL via Docker Compose | Relational data |
| ORM | TypeORM 1.x + `@nestjs/typeorm` | Entities and repositories |
| Migrations | `node-pg-migrate` | Versioned SQL schema |
| Authentication | Better Auth 1.7 + `@thallesp/nestjs-better-auth` | Email and password, cookie session |
| Validation | Zod 4 + `StandardSchemaValidationPipe` | Input schemas |
| Cache | `cache-manager` 7 + `@nestjs/cache-manager` | In-memory cache with a TTL |
| Security | Arcjet (`@arcjet/nest`) | Shield (WAF) and per-IP rate limiting |
| Configuration | `@nestjs/config` | Environment variables |
| Tests | Vitest 4 + `@nestjs/testing` | Unit tests |
| Quality | oxlint (type-aware) + Prettier | Linting and formatting |
| LLM | Claude Code | Pair programming with an agent |

---

## Architecture

### Folder structure

```
src/
├── main.ts                      # bootstrap: body parser off, then setupApp() and listen
├── app.setup.ts                 # setupApp(): global interceptor and CORS (shared with the e2e tests)
├── app.module.ts                # root module: imports infra and features, registers the Zod pipe and the filter
├── common/                      # shared building blocks
│   ├── decorators/              #   @ResponseMessage()
│   ├── filters/                 #   AllExceptionsFilter (error envelope)
│   └── interceptors/            #   ResponseInterceptor (success envelope)
├── lib/                         # infrastructure (@Global modules)
│   ├── arcjet/                  #   Shield + rate limit as a global guard
│   ├── auth/                    #   Better Auth instance and roles
│   ├── cache/                   #   CacheModule + TTL parser
│   ├── cors/                    #   CORS_ALLOWED_ORIGIN parser
│   └── database/                #   TypeORM connection
└── module/                      # features
    ├── user/                    #   entity, service, controller
    └── hackaton/                #   entities, Zod schemas, service, controller
migrations/                      # versioned SQL (Better Auth, role, hackaton)
test/                            # end-to-end suite (*.e2e-spec.ts) and its helpers
.husky/pre-push                  # git hook: lint, unit tests and build before every push
.github/workflows/ci.yml         # CI: lint, unit tests, build and e2e on pull requests into main
```

Organization rule: **infrastructure in `lib/`, features in `module/<name>/`, anything cross-cutting in `common/`**. Every infrastructure integration gets its own module.

### Request lifecycle

```mermaid
flowchart LR
  C["Client"] --> CORS["CORS"]
  CORS --> G["Global guards<br/>Arcjet · AuthGuard + @Roles"]
  G --> P["Zod pipe<br/>validates body and params"]
  P --> H["Controller"]
  H --> S["Service"]
  S --> K[("Cache")]
  S --> R["TypeORM repository"]
  R --> DB[("PostgreSQL")]
  H --> I["ResponseInterceptor<br/>{ statusCode, message, data }"]
  I --> C
  G & P & H & S -. "error" .-> F["AllExceptionsFilter<br/>{ statusCode, message, data }"]
  F --> C
```

A success leaves through the `ResponseInterceptor`; an error thrown by a guard, the pipe, the controller or the service leaves through the `AllExceptionsFilter`. Both produce the same envelope.

The `/api/auth/*` routes (sign-up, sign-in, session) are served by Better Auth itself and keep its own response format.

### Data model

```mermaid
erDiagram
  USER ||--o{ HACKATON : "authors"
  USER ||--o{ HACKATON_PARTICIPANT : "joins"
  HACKATON ||--o{ HACKATON_PARTICIPANT : "has"

  USER {
    text id PK
    text email UK
    user_role role "PARTICIPANT or ADMIN"
  }
  HACKATON {
    uuid id PK
    text name
    text description "optional"
    timestamptz startDate
    timestamptz endDate "CHECK endDate greater than startDate"
    boolean isActive
    text authorId FK
  }
  HACKATON_PARTICIPANT {
    uuid id PK
    uuid hackatonId FK
    text userId FK
    timestamptz joinedAt "when they joined"
  }
```

`UNIQUE (hackatonId, userId)` stops a user from joining twice. Deleting a hackathon or a user removes the participations in cascade. The author of a hackathon, however, cannot be deleted (`RESTRICT`).

### Architecture decisions

| Decision | Why | Trade-off |
|---|---|---|
| **SQL migrations**, TypeORM with `synchronize: false` | The schema (including the Better Auth tables) has a single owner and is versioned. The ORM never alters the database. | Entities and migrations must be kept in sync by hand. |
| **TypeORM entities**, no raw SQL in services | Short, typed services that are easy to test with mocked repositories. | Less fine-grained control over the generated SQL. |
| **Zod with `StandardSchemaValidationPipe`** | The schema is the source of truth and of the type (`z.output`). No DTO classes. | A pattern that is still new in Nest. |
| **Cache in the service**, not in `CacheInterceptor` | The interceptor keys on the URL and does not invalidate on writes. | More code, but explicit invalidation. |
| **Decision reads go straight to the database** (`join`, `update`) | A stale cache never decides a rule: a hackathon that was just deactivated does not accept sign-ups. | One extra read on those routes. |
| **`join` in one transaction with a row lock** (`FOR SHARE`) | The "is it active?" check and the insert cannot be split by a concurrent change. See [ACID and transactions](#acid-and-transactions). | A short wait when an admin edits the same hackathon at that moment. |
| **One envelope for successes and errors** | Clients parse a single shape. Unexpected errors never leak SQL or stack traces: the client gets `Internal server error` and the details go to the log. | `/api/auth/*` keeps Better Auth's own format. |
| **Better Auth's origin check set explicitly** (`disableOriginCheck: false`) | Left unset, Better Auth turns the check off when `NODE_ENV=test`, so test and production would differ. Found while writing the e2e suite. | None: it is the production default. |
| **One list of origins for CORS and CSRF** | `CORS_ALLOWED_ORIGIN` feeds both `main.ts` and `trustedOrigins`, so they cannot drift apart. | The package's built-in CORS was turned off (it does not include `PATCH`). |
| **Date rule only in the application**, not a `CHECK` | "Future date" depends on the clock and would go stale in the database. | It only holds at write time. |
| **Roles as a Postgres enum** | The database rejects an invalid role. | A new role needs a migration. |

---

## ACID and transactions

A relational database such as Postgres gives four guarantees to a **transaction**: a group of statements that succeeds or fails as one unit. This project leans on those guarantees instead of re-implementing them in application code.

| Property | In one sentence | How it shows up in this project |
|---|---|---|
| **A**tomicity | All or nothing. | `join` is one transaction (check + insert): if anything fails, nothing is saved. Deleting a hackathon removes its participations in the same statement (`ON DELETE CASCADE`). A refused duplicate join leaves no row behind. |
| **C**onsistency | The data always obeys the rules. | The database itself enforces them: primary keys, `UNIQUE` (e-mail; `hackatonId` + `userId`), `CHECK (endDate > startDate)`, foreign keys (`RESTRICT` / `CASCADE`), `NOT NULL` and the `user_role` enum. A buggy query or a manual `UPDATE` cannot break them. Rules that depend on the clock or on state ("future dates", "only active hackathons") live in the application. |
| **I**solation | Concurrent transactions do not see each other's half-done work. | Postgres's default level (`READ COMMITTED`) plus an explicit row lock where it matters. See the case study below. |
| **D**urability | Once committed, it survives a crash. | Postgres flushes its write-ahead log before a commit returns, and the data directory is mounted as `db-data/`, so recreating the container keeps the data. |

### Case study: the atomic join

**The problem.** A "check, then insert" in two separate steps has a race:

```
Participant:  reads the hackathon        → isActive = true
Admin:        deactivates it, commits    → isActive = false
Participant:  inserts the participation  ← joined a hackathon that was already closed
```

`READ COMMITTED` does not prevent this: each statement only sees what was committed when it started.

**The fix.** The check and the insert run in one transaction, and the hackathon row is locked in between:

```ts
await this.dataSource.transaction(async (manager) => {
  const hackaton = await manager.findOne(Hackaton, {
    where: { id: hackatonId },
    lock: { mode: 'pessimistic_read' }, // SELECT ... FOR SHARE
  });
  if (!hackaton) throw new NotFoundException(`Hackaton ${hackatonId} not found`);
  if (!hackaton.isActive) throw new BadRequestException('This hackaton is not active');

  return manager.save(manager.create(HackatonParticipant, { hackatonId, userId }));
});
```

`FOR SHARE` is a read lock that makes writers (`UPDATE` and `DELETE` on that row) wait until the transaction ends, while other readers carry on. So there are only two possible orders, and no in-between:

- the admin's change commits first: the join waits, then sees `isActive = false` and is refused with `400`;
- the join commits first: the admin's change waits a moment and then applies.

Two other concurrent cases are covered too:

- **The same user joining many times at once** (a double click): the `UNIQUE (hackatonId, userId)` constraint lets one insert win and the rest get `409`. Postgres aborts the losing transactions, so nothing is saved by them.
- **Different users joining at once**: `FOR SHARE` locks do not conflict with each other, so nobody waits for anybody.

**How it is tested.** The e2e suite holds an open transaction on a second connection that sets `isActive = false`, fires the join, and asserts that it does **not** answer until that transaction commits, and then answers `400`. Another test fires 10 simultaneous joins by the same user and expects exactly one `201`. Removing the `lock` line makes the first test fail, which is how we know it tests something.

### What ACID does not cover here

- **The cache.** It lives in memory, outside the database transaction. Writes invalidate it *after* the commit, so a change made behind the API's back (or a crash between commit and invalidation) can be served stale for up to the TTL. That is why `join` and `update` read the database, never the cache.
- **Better Auth.** It uses its own Postgres connection pool, so sign-up is not part of the same transaction as the application's writes.
- **`PATCH` is last-write-wins.** It reads, validates and writes in separate statements, so two admins editing the same hackathon at once can overwrite each other. Optimistic locking (a version column) would fix it; see [next steps](#limitations-and-next-steps).

---

## API

Base URL: `http://localhost:3000`

### Authentication (Better Auth)

| Method and route | Description |
|---|---|
| `POST /api/auth/sign-up/email` | Sign up (`name`, `email`, `password`). The `role` field is **ignored**: every user starts as `PARTICIPANT`. |
| `POST /api/auth/sign-in/email` | Sign in. Returns the session cookie. |
| `GET /api/auth/get-session` | Current session. |
| `POST /api/auth/sign-out` | Ends the session. |

### Hackathons

| Method and route | Who can call it | Description |
|---|---|---|
| `GET /hackaton` | Anyone | List (cached) |
| `GET /hackaton/:id` | Anyone | Detail (cached); 404 if it does not exist |
| `POST /hackaton` | `ADMIN` | Create; the author comes from the session |
| `PATCH /hackaton/:id` | `ADMIN` | Partial update; `description: null` clears the field |
| `DELETE /hackaton/:id` | `ADMIN` | Delete (participations go in cascade) |
| `POST /hackaton/:id/join` | `PARTICIPANT` | Join an **active** hackathon; 409 if already joined |
| `GET /hackaton/:id/participants` | `ADMIN` | Who joined, with name, email and `joinedAt` |

### Users

| Method and route | Who can call it | Description |
|---|---|---|
| `GET /user/all` | `ADMIN` | List all users |
| `GET /user/:id` | Signed in | One user; 404 if it does not exist |

### Response format

Every response from the Nest routes, **success or error**, has the same three fields: `{ statusCode, message, data }`.

A success (the message can be changed per route with `@ResponseMessage('...')`, and defaults to `Success`):

```json
{
  "statusCode": 201,
  "message": "Hackaton created",
  "data": { "id": "…", "name": "AI Hackathon", "isActive": true }
}
```

An error has `data: null`:

```json
{ "statusCode": 404, "message": "Hackaton 7f3c… not found", "data": null }
```

A validation error (`400`) is reported as `Validation failed`, with every problem listed in `data`:

```json
{
  "statusCode": 400,
  "message": "Validation failed",
  "data": ["name: Invalid input: expected string, received undefined", "endDate: endDate must be a future date"]
}
```

Unexpected errors (`500`) always answer `Internal server error`: the real cause is logged, never sent to the client. The `/api/auth/*` routes keep Better Auth's own format.

### Business rules

- `startDate` and `endDate` must be **future dates**, in ISO 8601 with a time zone (e.g. `2026-12-10T09:00:00Z`).
- `endDate` must be after `startDate`. On `PATCH`, the check also uses the value that is already stored.
- On `PATCH`, dates are only validated when sent: a hackathon in progress can still be renamed or deactivated.
- Only `PARTICIPANT` users can join, and only hackathons with `isActive = true`.
- Each user can join each hackathon only once (enforced by a `UNIQUE` constraint in the database).
- Joining is **atomic**: the "exists and is active" check and the insert happen in one transaction that locks the hackathon row. See [ACID and transactions](#acid-and-transactions).
- A user's role **cannot be set by the client**. To create an admin, promote them directly in the database:

  ```sql
  UPDATE "user" SET role = 'ADMIN' WHERE email = 'you@example.com';
  ```

### Cache

Public hackathon reads (`GET /hackaton` and `GET /hackaton/:id`) are cached (`hackaton:all` and `hackaton:<id>`), with a default TTL of 1 minute (`CACHE_TTL_MS`). `create`, `update` and `remove` invalidate the affected keys immediately. The store is in memory, so it only works for **a single instance**.

---

## Security

- **Cookie session** (Better Auth). The browser sends the cookie (`credentials: true`), so `*` is never accepted for CORS.
- **RBAC**: the package's global `AuthGuard` requires a session everywhere. Public routes are marked with `@AllowAnonymous()` and restricted by role with `@Roles([...])`.
- **Role out of the client's reach**: the `role` field uses `input: false` in Better Auth.
- **Arcjet**: Shield (WAF) and a sliding window of **10 requests per minute per IP**, applied to every route. `ARCJET_MODE=DRY_RUN` only logs; `LIVE` blocks.
- **CORS and CSRF**: the allowed origins come from `CORS_ALLOWED_ORIGIN`. An origin outside the list does not get `Access-Control-Allow-Origin`, and Better Auth rejects it with `INVALID_ORIGIN`.
- **Validation**: every body and every `:id` goes through a Zod schema (the `id` must be a UUID).
- **Parameterized SQL**: no SQL is built from input text.
- **Secrets stay out of the repository**: `.env`, `db-data/`, keys and local tool state are in `.gitignore`. Only `.env.example` is versioned.

---

## Getting started

### Prerequisites

- Node.js 24 (or 22.22.3 or newer)
- Docker (for Postgres)

### Step by step

```bash
# 1. dependencies
npm install --legacy-peer-deps
#    --legacy-peer-deps: @arcjet/nest declares Nest ^10 || ^11, and this project uses Nest 12

# 2. environment variables
cp .env.example .env
#    edit .env: generate the secret with `openssl rand -base64 32` and fill in ARCJET_KEY

# 3. database
docker compose up -d database

# 4. migrations
npm run db:migrate

# 5. run
npm run start:dev          # http://localhost:3000
```

### Environment variables

| Variable | Description | Example |
|---|---|---|
| `PORT` | API port | `3000` |
| `BETTER_AUTH_URL` | Public URL of the API | `http://localhost:3000` |
| `BETTER_AUTH_SECRET` | Session secret | `openssl rand -base64 32` |
| `CORS_ALLOWED_ORIGIN` | Front-end origins, comma-separated. Empty turns CORS off. | `http://localhost:5173` |
| `DATABASE_URL` | Connection for the app and the migrations | `postgresql://username:password@localhost:5432/jsm-hackaton` |
| `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB` | Read by Docker Compose | |
| `ARCJET_KEY`, `ARCJET_ENV`, `ARCJET_MODE` | Arcjet key, environment and mode (`DRY_RUN` or `LIVE`) | `DRY_RUN` |
| `CACHE_TTL_MS` | Cache TTL in milliseconds (default `60000` = 1 minute) | `60000` |

The app **fails at startup** with a clear message if `CORS_ALLOWED_ORIGIN` or `CACHE_TTL_MS` is invalid.

### Scripts

| Command | What it does |
|---|---|
| `npm run start:dev` | Starts with hot reload |
| `npm run build` and `npm run start:prod` | Builds and runs the build |
| `npm test` | Unit tests (Vitest) |
| `npm run test:e2e` | End-to-end tests (needs a dedicated database; see [Tests](#tests)) |
| `npm run lint` | oxlint with type checking |
| `npm run db:migrate` | Applies the migrations |
| `npm run db:migrate:down` | Reverts the last migration |
| `npm run db:migrate:create -- <name>` | Creates a SQL migration |

---

## Tests

There are two layers: fast **unit tests** that need nothing running, and an **end-to-end suite** that talks to a real Postgres.

### Unit tests

They live **next to the code** (`*.spec.ts`) and run with `npm test`.

| What is tested | How |
|---|---|
| Service rules | Mocked repositories (`vi.fn()`) |
| Cache | A **real** in-memory cache, to prove hit, miss and invalidation |
| Route protection | Reads the `@Roles` and `@AllowAnonymous` metadata on the controller |
| Zod schemas | A valid case and invalid ones, with dates **relative to "now"** so they do not go stale |
| Env parsers | `CORS_ALLOWED_ORIGIN` and `CACHE_TTL_MS`, including invalid values |
| Exception filter | Every kind of exception becomes the envelope; an unexpected error never leaks its message |
| Transaction in `join` | The check and the insert use the transaction's manager, with the `FOR SHARE` lock |
| Controllers | Delegation (the author comes from the session; `join` uses the session user, never the body) and the envelope message of every route |
| `setupApp` | Registers the interceptor; CORS stays off when unset, and uses the exact origins with credentials and `PATCH` when set; an invalid list fails at startup |
| Arcjet | The rules (Shield + 10 requests per minute), the mode on each rule, and `ARCJET_MODE` parsing (default `DRY_RUN`, invalid values fail) |
| Auth security options | The CSRF origin check is explicitly on; trusted origins are a list, never `*` |

### End-to-end tests

They live in `test/*.e2e-spec.ts`. They boot the **real application** (every module, guard, pipe, filter and interceptor, through the same `setupApp()` that `main.ts` uses) and call it over HTTP with supertest, against a **real Postgres**. Only Arcjet's guard is replaced, because it needs an external service and rate limits per IP.

| Spec | What it covers |
|---|---|
| `auth` | Sign-up defaults to `PARTICIPANT`; a role sent by the client is ignored; sign-in; Better Auth keeps its own format; the CSRF origin check; role-based access to `/user` |
| `hackaton` | Create, read, update and delete; who may do what; every validation and date rule; the error envelope; cache hit and invalidation |
| `hackaton-join` | Join rules, the participants list, cascade delete, and **concurrency**: simultaneous duplicate joins, many users at once, and a join that waits for an admin's open transaction |
| `cors` | Preflight for an allowed origin (`PATCH` included), a refused origin, headers on a normal response |

To run them locally you need a **dedicated, migrated database**:

```bash
docker compose up -d database
docker compose exec database psql -U username -d postgres -c 'CREATE DATABASE "jsm-hackaton-e2e"'

export DATABASE_URL=postgresql://username:password@localhost:5432/jsm-hackaton-e2e
npm run db:migrate     # an exported DATABASE_URL wins over .env
npm run test:e2e
```

Safety rails: the suite **requires** `DATABASE_URL` (it is never read from `.env`) and **refuses** any database whose name does not contain `e2e` or `test`, so it cannot touch your development data. Each file removes what it created (users with `e2e-…@test.dev` e-mails and their hackathons). Files run one after another because they share the database.

### CI

A GitHub Actions workflow (`.github/workflows/ci.yml`) runs on **every pull request into `main`**, with two jobs in parallel:

| Job (check name) | Steps |
|---|---|
| **Lint, test and build** | `npm ci` → lint → unit tests → build |
| **End-to-end tests** | A throwaway `postgres:18` service container (database `hackaton_e2e`) → `npm ci` → `npm run db:migrate` → `npm run test:e2e` |

A new push to the same PR cancels the run in progress. To make it a real gate, require **both** checks in the repository's branch protection (or ruleset) for `main`, so a failing PR cannot be merged.

### Git hook (Husky)

A `pre-push` hook (`.husky/pre-push`) runs the same checks as the first CI job **before every `git push`**, and cancels the push if any of them fails: `npm run lint` → `npm test` (unit tests) → `npm run build`. The e2e suite stays in CI because it needs a database. A broken branch is caught on your machine in seconds, and CI remains the safety net.

- It is activated by `npm install` (the `prepare` script runs `husky`). To activate it by hand: `npm run prepare`.
- Git runs hooks without your shell setup, so the hook loads nvm and uses the Node version in `.nvmrc` (Node 24).
- To skip it once: `git push --no-verify`. CI still checks the pull request.
- CI sets `HUSKY=0`, so it does not install the hook.

---

## How the LLM was used

This project was built in **pair programming with Claude Code** (Anthropic's command-line agent). The split of roles was always the same: **the person decides and reviews; the agent reads, implements and verifies.**

### The flow for each feature

1. **A short request in plain language**, such as "add CORS with an env var" or "switch to TypeORM and clean up those selects".
2. The agent **reads the existing code and the official documentation** before writing anything (the Nest version used is newer than the model's knowledge).
3. It **implements** following the project's conventions.
4. It **verifies**: `tsc`, `oxlint` and `vitest`, then starts the app and tests the endpoints for real.
5. It **cleans up** the test data it created and **reports**: what it did, the decisions it made and the limits.
6. The person reviews, disagrees or accepts, and the cycle starts again.

### Guard-rails (what kept the agent on track)

| Mechanism | Purpose |
|---|---|
| `AGENTS.md` (root) | Warns that Nest is newer than the model and points to the official documentation (`llms.txt`) and the first-party packages |
| `src/CLAUDE.md` and `src/AGENTS.md` | Code conventions: always DI, one module per integration, features in `src/module/`, shared code in `src/common/` |
| Skills (`.claude/skills`, `skills-lock.json`) | `architect`, `better-auth-best-practices` and `create-auth`: reusable playbooks for decisions and integrations |
| **Read-only git for the agent** | The agent never runs `commit`, `push` or `checkout`. It only drafts the message. The person writes to git. |
| Read-only subagents | Documentation pages are read by a subagent that returns only a summary, keeping the main context lean |
| Mandatory verification | Nothing is called done without `tsc`, lint, unit tests and the e2e suite (a real call to the API) |
| Permissions | The permission system blocked, for example, deleting files in a repository with no commits (irreversible) |

### Where the person changed course

- **"Follow the integration guide exactly."** The agent had built its own authentication module. The person told it to follow the official Better Auth guide, and the agent switched to the `@thallesp/nestjs-better-auth` package.
- **"Use the package's guard and roles decorator."** Instead of writing a custom guard, the package's `@Roles` and `AuthGuard` do the work.
- **"Clean up those selects."** Data access moved from raw SQL to TypeORM entities. The data layer changed three times (Prisma, then `pg` with `node-pg-migrate`, then TypeORM with SQL migrations), and every trace of Prisma was removed.

### Bugs that verification caught (and that plausible-looking text would have let through)

| Problem | How it showed up |
|---|---|
| `CACHE_TTL_MS` arrived as **text**, so the cache would compute `Date.now() + "60000"` as a string | Code review while turning the TTL into an environment variable |
| The CORS parser accepted `localhost:5173` and produced the origin `"null"` | A unit test written for that case failed |
| The package's built-in CORS does not include `PATCH`, which would break the preflight of `PATCH /hackaton/:id` | Reading the package's code before integrating it |
| Date tests would go stale over time | Review: the specs switched to relative dates |
| Better Auth's CSRF origin check is **silently off when `NODE_ENV=test`**, so test and production would behave differently | Writing the e2e test for it: expected `403`, got `401`. The option is now set explicitly. |
| The 10-per-minute rate limit returning `403 Forbidden resource` during tests | A real test against the app; the tests were then run with `DRY_RUN` |

### Lessons

- **Context beats prompting.** `AGENTS.md`, conventions and skills made more difference than rewording requests.
- **LLMs slip on small details** (an API version, the type of an env var, a file path). What holds that back is **really verifying**, not trusting the text.
- **Short requests and explicit decisions** work better: when there is a design choice, the agent recommends and records the trade-off, and the person confirms.
- **A test only counts if it can fail.** After writing the concurrency test for `join`, the agent removed the lock on purpose, watched the test fail, and put it back.
- **The human stays responsible**: deciding what to build, reviewing the diff and making the commit.

> This README was also drafted with the help of an LLM, from the repository's code. Review it before publishing.

---

## Limitations and next steps

This is a study project. To go further:

- [ ] A **shared cache** (Redis) to run more than one instance; the current store is per process
- [ ] **Migrations through TypeORM** (or generating them from the entities), to unify the workflow
- [ ] **Optimistic locking** (a version column) so two concurrent `PATCH`es cannot overwrite each other
- [ ] **Pagination** on `GET /hackaton` and `GET /user/all`
- [ ] **Email verification** and password recovery in Better Auth
- [ ] **Role management through an API** (today, promoting an admin is an `UPDATE` in the database)
- [ ] A **Dockerfile** for the API, and a deploy step in the CI (today it lints, tests, builds and runs the e2e suite)
- [ ] **Observability**: structured logs, metrics and tracing
- [ ] A **looser rate limit** in development (today it is 10 per minute per IP)

---

## Common problems

| Symptom | Cause and fix |
|---|---|
| `403 MISSING_OR_NULL_ORIGIN` in Postman | Better Auth requires the `Origin` header on `POST`. Add `Origin: http://localhost:3000`. |
| `403 Forbidden resource` on everything, suddenly | That is the Arcjet rate limit (10 per minute per IP). Wait a minute or use `ARCJET_MODE=DRY_RUN`. |
| `403 Insufficient permissions` | The route requires `ADMIN` (or `PARTICIPANT`) and your user has another role. |
| `select * from user` returns `username` | `user` without quotes is a reserved word in Postgres. Use `select * from "user"`. |
| `npm run test:e2e` says it needs `DATABASE_URL`, or refuses a database | Point `DATABASE_URL` at a dedicated, migrated database whose name contains `e2e` or `test` (see [Tests](#tests)). It is never read from `.env`. |
| `service "database" is not running` or `ECONNREFUSED` on port 5432 | The Postgres container is down. Run `docker compose up -d database`: the data is kept in `db-data/`. |
| The `pre-push` hook fails with `npm: command not found` or uses the wrong Node | Git runs hooks without your shell setup. The hook loads nvm from `$NVM_DIR` (default `~/.nvm`); make sure the version in `.nvmrc` is installed (`nvm install`). |
| `npm install` fails with `ERESOLVE` | Use `npm install --legacy-peer-deps` (see step 1 above). |
| The front-end gets a CORS error | Check `CORS_ALLOWED_ORIGIN` (exact origin, with scheme and port) and restart the app. |
| The API returns an old hackathon right after I changed the database by hand | That is the cache (1-minute TTL). Edit through the API, which invalidates immediately, or wait for the TTL. |

---

## References

- [NestJS](https://docs.nestjs.com) · [TypeORM](https://typeorm.io) · [Better Auth](https://better-auth.com/docs/integrations/nestjs) · [Zod](https://zod.dev)
- [cache-manager](https://github.com/jaredwray/cacheable) · [Arcjet](https://docs.arcjet.com) · [node-pg-migrate](https://salsita.github.io/node-pg-migrate)
