# Architecture

```
browser                          server                         provider
memory + IndexedDB   <-- pull    database mirror  <-- sync      task tracker
optimistic outbox    commands -> command runner   writes ->
                     <-- poke    WebSocket        <-- webhooks
```

## The web app

- `apps/web/src/replica/` holds a copy of every record that the person may see. The screens read only this copy.
- A change is a **command** (`packages/core/src/commands.ts`). The store shows its result at once, on top of the last known state, and keeps it in an outbox in IndexedDB.
- The answer of the server replaces the guess. A refused command disappears, and the person gets the reason.
- Several tabs share one database. One tab, chosen with Web Locks, writes to it.
- Lists are virtual. A row subscribes only to its own record.
- Each open workspace has a `WorkspaceReplica`: its own database in IndexedDB, outbox, cursor and WebSocket. `Replica` joins them in one `Store`, so the screens do not know about it. `routing.ts` decides which workspace gets a command.
- The store keeps the last known state per workspace, because each has its own revisions, and because a person can be in two workspaces of one tracker. `store.userIds` are all accounts of the person, and "me" is any of them.
- A workspace that lost its connection shows its local copy and keeps the changes until the person connects it again.

## The server

- `sync/` mirrors the provider into a database. Every record has a revision. A client asks for everything after its last revision and gets only the difference.
- `storage/` is the port to the database, with SQLite, Postgres and MongoDB behind it. The port finds, saves and removes rows of typed tables. Only what a client gets since its last revision is a query of its own: one statement in SQL, a few reads of one snapshot in MongoDB.
- Every change of the mirror goes through `Replica.change`. It takes the next revision first, which locks the replica, so changes happen one after the other and a client never misses one. The `Draft` collects the writes and saves them in batches at the end.
- The WebSocket only says that something changed. The data always comes through the pull, so a lost message loses nothing.
- Each workspace is a replica with its own revisions. The address of a request names it (`/api/w/<key>/...`), and the server takes the account that the person has there. `home` is the replica for what belongs to no workspace.
- Webhooks only make the server look earlier. The event cursor of each project decides what changed.
- The project that somebody looks at is synced before all others.

### Who sees what

A record belongs to **scopes**: the workspace, a project or a person. A person has grants for scopes. A pull returns the records in the granted scopes, and hides placements in projects that the person cannot see. A sync with the account of one person can only remove a record from scopes that this person can see.

Every read and write uses the token of the person. Tokens are encrypted in the database.

### Pull requests

`code-hosts/` is the port to a code host, with GitHub behind it. `sync/pull-request-sync.ts` keeps the pull requests in the same mirror, in a scope for each repository. A person gets the grant for a repository only when their own account at the code host can read it, and loses it at the next check when it cannot. The mirror has what lists need. Descriptions, discussions and changes go through `api/pull-requests.ts` straight from the code host to the browser, with the token of the person.

The provider finds the issues in the text of a pull request (`taskIdsIn`), because only it knows how a link to an issue looks.

In the browser, `reviews/projection.ts` shows an action at once, and the answer replaces the guess.

### The built-in tracker

`providers/vinyasa/` implements the same port as the others, over the tables `own_*`. It is the only place that reads and writes them. The mirror on top of it is the usual one, so scopes, pulls and agents work without a special case. Because nobody changes these tables from outside, a command tells at once which records changed, and the others see it without a poll.

Two things exist only there. `ProviderConnection.manager` executes the commands for projects and labels. It is `null` for a tracker that manages them itself, and the app then hides these actions. `workspaces/` has the people of a workspace: roles, invitations, leaving.

Files are in the folder `files/` of `DATA`.

### Who you are

`auth/` answers who the person is (OpenID Connect, GitHub, a link by mail). The connection to a provider is separate, so the way to sign in and the task system can change independently. `workspaces/` knows which workspaces a person has open, and with which account.

### Coding agents

`agents/` is an MCP server and the OAuth server that gives agents their access. The tools read the same mirror as the browser, through `MemberRecords`, with the grants of the person in each workspace that they chose for the agent. They change issues with the same commands. Filters, groups and orders come from `packages/lists/`, which the web app uses too, so an agent sees a list as the person sees it.

The OAuth server is our own code, because the known libraries do not support Bun. `agents.test.ts` runs the client of the MCP SDK against it.

`sign-in-checks.ts` asks the issuer every hour if the accounts are still active.

## Add a provider

The rest of the server knows a task system only through `apps/server/src/providers/port.ts`.

1. Create `apps/server/src/providers/<name>/` and implement `Provider`: how to connect an account, and a `ProviderConnection` that reads snapshots, reads changes since a cursor and executes commands.
2. Translate its workflow to `Status`, its fields to `Property`, and its text format to `RichNode`. When a text cannot be translated without loss, mark the description as not editable.
3. Throw `ProviderError` with the failure (`unauthorized`, `notFound`, `rejected`, `unavailable`). The engine retries, takes back or signs out.
4. Add it to `providersOf` in `apps/server/src/index.ts`, and its settings to `config/`.

The web app needs no change. It shows the name of the provider of each workspace that the session reports.

## Add a code host

Implement `CodeHost` of `apps/server/src/code-hosts/port.ts` in `apps/server/src/code-hosts/<name>/`, choose it in `apps/server/src/index.ts`, and add its settings to `config/`.
