# AGENTS.md

Vinyasa is a fast client for a task tracker with two-way sync, with a built-in tracker for people who have none. TypeScript on Bun 1.5+, a Bun workspace: the server in `apps/server/` (Hono, SQLite, Postgres or MongoDB), the web app in `apps/web/` (React), the homepage in `apps/site/` (static files without a build), the documentation website in `apps/docs/` (VitePress over `docs/`), the shared types in `packages/core/`, the logic of lists for the browser and for agents in `packages/lists/`, a simulated Asana in `packages/fake-asana/` and GitHub in `packages/fake-github/`. Bun runs the `.ts` files directly.

## Read first

- [docs/product.md](docs/product.md): what we build and for whom, the principles, the words, the decisions, what is not planned, and the known gaps. Read it before you design something.
- [docs/architecture.md](docs/architecture.md): how the browser, the server and the provider work together.
- [docs/development.md](docs/development.md): where things are, the steps of common changes, and the traps.

When a change makes one of them wrong, correct it in the same commit. A new decision that limits later work gets a row in docs/product.md.

## Commands

| Command | Use |
| --- | --- |
| `bun run demo` | The app against the simulated Asana, on port 4800 |
| `bun run dev` | The same with hot reload, on port 4810. With a `.env` it uses the real settings |
| `bun run verify` | Type check, lint, tests, build. It must pass |
| `bun run test:browser` | Browser tests. Once before: `bunx playwright install --only-shell chromium` |
| `TEST_DATABASE=postgres://... bun run test` | The server tests against Postgres or MongoDB (`mongodb://...`). Each test makes its own database and drops it. [How to start one](docs/development.md#test-with-another-database) |
| `bun run test:contract` | Checks requests and the simulation against the OpenAPI description of Asana. Needs the network |
| `bun run dev:docs` | The documentation website with hot reload |
| `bunx vp fmt` | Format |

`bun run test` runs the tests, with Vitest. `bun test` and `bun build` are other tools of Bun, do not use them here.

## Code rules

- No comments. Names explain the code.
- No `any` and no `as` casts except `as const`. Check input with zod only at the boundaries: settings, requests, answers of remote APIs, stored values.
- Exact dependency versions. No emoji.
- The UI must be ultra fast: that is the point of the product. Keep the goals in [docs/product.md](docs/product.md#speed), and try a change of a list with the 2,000 issues of the demo.
- The web app never waits for the server to show a change. A new action is a command in `packages/core/src/commands.ts`, its projection in `apps/web/src/replica/overlay.ts` and its execution in the provider.
- Only `apps/server/src/providers/asana/` knows Asana, only `apps/server/src/providers/vinyasa/` reads and writes the tables `own_*` of the built-in tracker, and only `apps/server/src/code-hosts/github/` knows GitHub pull requests. A new provider, sign-in method, mail service or database is one file or folder plus one line in its list.
- Only `apps/server/src/storage/` knows the databases. The rest reads and writes through `Queries` with the tables of `tables.ts`, without SQL. The work of a `transaction` can run twice, so it changes nothing outside of the database and calls no other service.
- Nothing from a real workspace and no names of organizations in code, tests, docs and commits. Screenshots show only the demo workspace.
- Code and pull requests are read and changed only with the own token of the person who asks. Never show one person what another one could read.
- `.env` and `data/` hold secrets and real issues. Never commit them or copy from them. Never try out a change on a real workspace, use the demo.
- Write nothing back to the provider that could lose content. What cannot be translated is not editable.

## Tests

- Few tests, split into `// given`, `// when` and `// then`. One happy path per feature, plus a test for each fixed bug.
- No mocks of own code. Tests run the real server against `packages/fake-asana` and `packages/fake-github`. Extend the simulation when a feature needs more of Asana, then run the contract test.

## Delivery

Finished work that passes `bun run verify` and `bun run test:browser` goes straight to `main`.

## Docs

The README has one screenshot and one diagram, from `apps/site/pictures/`. More pictures go on the homepage.

`docs/` is also the documentation website, https://vinyasa-org.github.io/vinyasa/docs/. A new page gets a line in `docs/README.md` and in the sidebar of `apps/docs/.vitepress/config.ts`. A link to a file outside `docs/` must be a full GitHub address: a link that leads nowhere fails the build. `vue` is a dependency of the root too, because the pages in `docs/` resolve it from there.

The README and the general docs speak of the task tracker. What is special to one belongs into `docs/providers/`, and for GitHub into `docs/code-hosts/`. A new setting goes into [docs/configuration.md](docs/configuration.md) and `.env.example`. A change that a person sees goes into [docs/using-vinyasa.md](docs/using-vinyasa.md).
