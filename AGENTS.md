# AGENTS.md

Vinyasa is a fast client for a task tracker with two-way sync. TypeScript on Node 22.18+, a pnpm workspace: the server in `apps/server/` (Hono, SQLite or Postgres), the web app in `apps/web/` (React), the shared types in `packages/core/`, a simulated Asana in `packages/fake-asana/`. Node runs the `.ts` files directly.

## Commands

| Command | Use |
| --- | --- |
| `pnpm demo` | The app against the simulated Asana, on port 4800 |
| `pnpm dev` | The same with hot reload, on port 4810. With a `.env` it uses the real settings |
| `pnpm verify` | Type check, lint, tests, build. It must pass |
| `pnpm test:browser` | Browser tests. Once before: `pnpm exec playwright install --only-shell chromium` |
| `TEST_POSTGRES=postgres://... pnpm test` | The server tests against Postgres. Each test makes its own database and drops it |
| `pnpm test:contract` | Checks requests and the simulation against the OpenAPI description of Asana. Needs the network |
| `npx vp fmt` | Format |

## Code rules

- No comments. Names explain the code.
- No `any` and no `as` casts except `as const`. Check input with zod only at the boundaries: settings, requests, answers of remote APIs, stored values.
- Exact dependency versions. No emoji.
- The web app never waits for the server to show a change. A new action is a command in `packages/core/src/commands.ts`, its projection in `apps/web/src/replica/overlay.ts` and its execution in the provider.
- Only `apps/server/src/providers/asana/` knows Asana. A new provider, sign-in method, mail service or database is one file or folder plus one line in its list.
- SQL must run on SQLite and Postgres: `?` placeholders, `ON CONFLICT` with its columns, no functions that only one of them has.
- Nothing from a real workspace and no names of organizations in code, tests, docs and commits. No screenshots.
- Write nothing back to the provider that could lose content. What cannot be translated is not editable.

## Tests

- Few tests, split into `// given`, `// when` and `// then`. One happy path per feature, plus a test for each fixed bug.
- No mocks of own code. Tests run the real server against `packages/fake-asana`. Extend the simulation when a feature needs more of Asana, then run the contract test.

## Delivery

Finished work that passes `pnpm verify` and `pnpm test:browser` goes straight to `main`.

## Docs

The README and the general docs speak of the task tracker. What is special to one belongs into `docs/providers/`. A new setting goes into [docs/configuration.md](docs/configuration.md) and `.env.example`. How it works: [docs/architecture.md](docs/architecture.md).
