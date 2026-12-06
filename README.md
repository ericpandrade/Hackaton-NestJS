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
4. [API](#api)
5. [Security](#security)
6. [Getting started](#getting-started)
7. [Tests](#tests)
8. [How the LLM was used](#how-the-llm-was-used)
9. [Limitations and next steps](#limitations-and-next-steps)
10. [Common problems](#common-problems)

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
| Custom decorator and interceptor | `@ResponseMessage()` and `ResponseInterceptor` (`{ statusCode, message, data }` envelope) |
| ORM with entities and relations | TypeORM: `User`, `Hackaton`, `HackatonParticipant` |
| Versioned SQL migrations | `node-pg-migrate`, with `synchronize: false` in TypeORM |
| Integrity in the database | `UNIQUE`, `CHECK`, FKs with `CASCADE` and `RESTRICT`, a native Postgres enum |
| Cache-aside with invalidation | `cache-manager`: public reads are cached, writes invalidate |
| CORS and CSRF protection | `CORS_ALLOWED_ORIGIN` feeds both CORS and Better Auth's `trustedOrigins` |
| Environment-based configuration | `@nestjs/config`, `.env.example`, fail-fast on invalid values |
| Unit tests | Vitest, next to the code, with mocks and a real in-memory cache |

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
├── main.ts                      # bootstrap: body parser off, global interceptor, CORS
├── app.module.ts                # root module: imports infra and features, registers the Zod pipe
├── common/                      # shared building blocks
│   ├── decorators/              #   @ResponseMessage()
│   └── interceptors/            #   ResponseInterceptor (response envelope)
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
```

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
| **One list of origins for CORS and CSRF** | `CORS_ALLOWED_ORIGIN` feeds both `main.ts` and `trustedOrigins`, so they cannot drift apart. | The package's built-in CORS was turned off (it does not include `PATCH`). |
| **Date rule only in the application**, not a `CHECK` | "Future date" depends on the clock and would go stale in the database. | It only holds at write time. |
| **Roles as a Postgres enum** | The database rejects an invalid role. | A new role needs a migration. |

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

Every **successful** response from the Nest routes follows the envelope below. The message can be changed per route with `@ResponseMessage('...')`, and defaults to `Success`.

```json
{
  "statusCode": 201,
  "message": "Hackaton created",
  "data": { "id": "…", "name": "AI Hackathon", "isActive": true }
}
```

Errors keep Nest's default body (`{ message, error, statusCode }`).

### Business rules

- `startDate` and `endDate` must be **future dates**, in ISO 8601 with a time zone (e.g. `2026-12-10T09:00:00Z`).
- `endDate` must be after `startDate`. On `PATCH`, the check also uses the value that is already stored.
- On `PATCH`, dates are only validated when sent: a hackathon in progress can still be renamed or deactivated.
- Only `PARTICIPANT` users can join, and only hackathons with `isActive = true`.
- Each user can join each hackathon only once (enforced by a `UNIQUE` constraint in the database).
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
| `npm run lint` | oxlint with type checking |
| `npm run db:migrate` | Applies the migrations |
| `npm run db:migrate:down` | Reverts the last migration |
| `npm run db:migrate:create -- <name>` | Creates a SQL migration |

---

## Tests

Unit tests live **next to the code** (`*.spec.ts`) and run with `npm test`.

| What is tested | How |
|---|---|
| Service rules | Mocked repositories (`vi.fn()`) |
| Cache | A **real** in-memory cache, to prove hit, miss and invalidation |
| Route protection | Reads the `@Roles` and `@AllowAnonymous` metadata on the controller |
| Zod schemas | A valid case and invalid ones, with dates **relative to "now"** so they do not go stale |
| Env parsers | `CORS_ALLOWED_ORIGIN` and `CACHE_TTL_MS`, including invalid values |

Beyond the unit tests, every feature was **checked against the real app**: the app starts, the endpoints are called with `curl` against the Docker Postgres, with a temporary admin and a temporary participant that are deleted at the end. That script was not committed as an e2e suite: `vitest.config.e2e.ts` exists, but there are no `*.e2e-spec.ts` specs yet. See [next steps](#limitations-and-next-steps).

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
| Mandatory verification | Nothing is called done without `tsc`, lint, tests and a real call to the API |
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
| The 10-per-minute rate limit returning `403 Forbidden resource` during tests | A real test against the app; the tests were then run with `DRY_RUN` |

### Lessons

- **Context beats prompting.** `AGENTS.md`, conventions and skills made more difference than rewording requests.
- **LLMs slip on small details** (an API version, the type of an env var, a file path). What holds that back is **really verifying**, not trusting the text.
- **Short requests and explicit decisions** work better: when there is a design choice, the agent recommends and records the trade-off, and the person confirms.
- **The human stays responsible**: deciding what to build, reviewing the diff and making the commit.

> This README was also drafted with the help of an LLM, from the repository's code. Review it before publishing.

---

## Limitations and next steps

This is a study project. To go further:

- [ ] A versioned **e2e suite** (the configuration already exists), instead of the manual `curl` script
- [ ] A **shared cache** (Redis) to run more than one instance; the current store is per process
- [ ] **Migrations through TypeORM** (or generating them from the entities), to unify the workflow
- [ ] **Pagination** on `GET /hackaton` and `GET /user/all`
- [ ] **Errors in the same envelope** as successful responses (an exception filter)
- [ ] **Email verification** and password recovery in Better Auth
- [ ] **Role management through an API** (today, promoting an admin is an `UPDATE` in the database)
- [ ] **Atomic join** (today `join` checks and inserts in two steps; the `UNIQUE` constraint still guarantees integrity)
- [ ] **CI** (lint, tests and build on every push) and a **Dockerfile** for the API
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
| `npm install` fails with `ERESOLVE` | Use `npm install --legacy-peer-deps` (see step 1 above). |
| The front-end gets a CORS error | Check `CORS_ALLOWED_ORIGIN` (exact origin, with scheme and port) and restart the app. |
| The API returns an old hackathon right after I changed the database by hand | That is the cache (1-minute TTL). Edit through the API, which invalidates immediately, or wait for the TTL. |

---

## References

- [NestJS](https://docs.nestjs.com) · [TypeORM](https://typeorm.io) · [Better Auth](https://better-auth.com/docs/integrations/nestjs) · [Zod](https://zod.dev)
- [cache-manager](https://github.com/jaredwray/cacheable) · [Arcjet](https://docs.arcjet.com) · [node-pg-migrate](https://salsita.github.io/node-pg-migrate)
