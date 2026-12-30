# Vinyasa

A fast, keyboard-first client for the task tracker that you already have. Your organization keeps its tracker as the place where the work lives, and gets a calm, dense issue tracker on top of it. Every change goes both ways.

> [!NOTE]
> Early version. Most of its tests run against a simulated tracker. Try it on a test workspace first.

## Try it in a minute

You need Node 22.18 or newer and pnpm. No account anywhere.

```sh
pnpm install
pnpm demo
```

Open <http://localhost:4800> and choose "Open the demo workspace". It has 2,000 issues and simulated colleagues who change things while you watch.

## What it does

- **Lists and boards** with grouping, ordering, filters, saved views, drag and drop and bulk changes
- **Issues** with a rich text editor, mentions, sub-issues, relations, comments, files and custom fields
- **Inbox, My issues** and a command menu that searches everything
- **Your projects**: the sidebar has the projects that you own, are a member of or starred. The Projects page finds all the others by name, team or lead
- **A shortcut for everything**: press `?` to see them, `Ctrl K` for commands, `Ctrl Z` to undo
- **Works through bad connections**: changes show at once, wait while you are offline, and arrive later
- **Your own identity**: everybody acts with their own account in the tracker, so authors, permissions and private projects stay right

## Why it is fast

The browser holds a copy of the issues, in memory and in IndexedDB. Every screen, filter and search reads that copy, so nothing waits for the network. A change shows at once and is sent in the background. If the tracker refuses it, it is taken back with a message. See [docs/architecture.md](docs/architecture.md).

## Run it for your organization

1. Connect your task tracker. For Asana, create an app at <https://app.asana.com/0/my-apps> with the redirect URL `https://vinyasa.example.com/api/connect/asana/callback`.
2. Copy `.env.example` to `.env` and fill in `ORIGIN`, `ASANA_ID` and `ASANA_SECRET`.
3. Choose how people sign in: Okta, Auth0 or any OpenID Connect issuer, Google, GitHub, a link by mail, or the task tracker itself. Several can be on at once.
4. Start it behind a reverse proxy with HTTPS that passes WebSockets:

```sh
docker build -t vinyasa .
docker run -d --env-file .env -p 4800:4800 -v vinyasa:/data vinyasa
```

The data is in SQLite in the volume. To use Postgres, set `DATABASE_URL` and `SECRET`.

Every setting: [docs/configuration.md](docs/configuration.md).

## Task tracker providers

The task tracker is a provider behind one interface. The sync engine, the API and the web app do not know which one it is.

| Provider | State |
| --- | --- |
| Asana | Works, with two-way sync, webhooks and OAuth |
| Jira and others | Not there yet. [How to add a provider](docs/architecture.md#add-a-provider) |

### Asana

| Asana | Vinyasa |
| --- | --- |
| Task, subtask | Issue, sub-issue |
| Section, or a status field | Status. Its kind (backlog, started, done...) comes from its name |
| Custom field "Priority" | Priority |
| Number field for points or an estimate | Estimate |
| Tag | Label |
| ID field | Issue key, such as WEB-42 |
| Dependency | Blocked by, blocks |

A project can choose other fields in its settings.

Limits:

- Descriptions with tables or embedded objects are shown but can only be edited in Asana, so nothing in them gets lost.
- Portfolios, goals, forms and rules are not shown.

## Known limits

- One server process. Two may overlap during a deployment with Postgres, but a second one does not tell the browsers of the first about changes.
- Completed tasks older than 90 days are not loaded (`COMPLETED_HISTORY_DAYS`). The search still finds them.

## Development

[AGENTS.md](AGENTS.md) has the commands and the rules, for people and for agents.

MIT license. Vinyasa is an independent project. It is not affiliated with the task trackers that it connects to.
