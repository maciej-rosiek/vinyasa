# Development

How the parts work together: [How it works](architecture.md). Commands and rules: [AGENTS.md](https://github.com/vinyasa-org/vinyasa/blob/main/AGENTS.md).

## Where things are

| Folder | What is in it |
| --- | --- |
| `packages/core/src/` | The model, the commands, the contract between browser and server, rich text |
| `apps/server/src/providers/` | The port to a task tracker, and one folder for each. `vinyasa/` is the built-in tracker |
| `apps/server/src/workspaces/` | Which workspaces a person has open, and the people of the built-in ones |
| `apps/server/src/code-hosts/` | The port to a service with pull requests, and one folder for each |
| `apps/server/src/sync/` | The mirror, who sees what, the jobs that sync, the execution of commands |
| `apps/server/src/storage/` | The database port, the tables, SQLite, Postgres and MongoDB, the encryption of tokens |
| `apps/server/src/agents/` | The MCP server for coding agents, its tools, and the OAuth server that gives them access |
| `packages/lists/src/` | What a list shows, for the browser and for agents: filters, grouping, ordering, search, inherited fields, dates |
| `apps/server/src/auth/`, `mail/`, `config/`, `api/` | Sign-in, mail, settings, HTTP and WebSocket |
| `apps/web/src/replica/` | The copy in the browser, the outbox, the projection of commands |
| `apps/web/src/lists/` | The screens of lists, tables, boards, filters and views, sub-issue trees |
| `apps/web/src/tasks/` | The page of an issue, the actions on issues, the composer |
| `apps/web/src/reviews/` | Pull requests: the lists, the page, the changes, the review |
| `apps/web/src/pickers/`, `projects/`, `inbox/`, `agents/`, `workspaces/`, `shell/`, `sign-in/` | The menus that change a value, and the other screens |
| `apps/web/src/rich-text/` | The editor and the read-only view |
| `apps/web/src/ui/` | Building blocks without knowledge of issues. Look here before you write a new one |
| `packages/fake-asana/` | The simulated Asana, its seed for the demo, and its made-up colleagues |
| `packages/fake-github/` | The simulated GitHub and its seed for the demo |
| `e2e/`, `contract/` | Browser tests, the check against the OpenAPI description of Asana |

## Common changes

**A new action on issues**

1. Add the command to `packages/core/src/commands.ts`.
2. Project it in `apps/web/src/replica/overlay.ts`, so the person sees it at once.
3. Execute it in each provider, in its `execute.ts`. When its target is not an issue, say in `apps/web/src/replica/routing.ts` which workspace gets it.
4. Offer it in `apps/web/src/tasks/actions.ts`. All menus, shortcuts and drags go through there, and it makes the action work for a selection and with undo.
5. When it helps an agent, offer it in `apps/server/src/agents/tools/`.

**A new field of the issue**

1. Add it to `Task` in `packages/core/src/model.ts`, and fill it in the mapping of the provider.
2. For filters, grouping, columns and search, see `filters.ts`, `filtering.ts`, `grouping.ts` and `list-search.ts` in `packages/lists/src/`, and `fields.tsx` and `columns.ts` in `apps/web/src/lists/`.
3. Show it to agents in `apps/server/src/agents/tools/present.ts`.

Records that are already in a database do not have a new field until the next sync of the issue or the project.

**A new option of a list**

Add it to the schema in `packages/lists/src/display.ts` with a default. Saved views are stored in this format, so old ones must stay readable.

**A new table or column**

1. Add it to `apps/server/src/storage/tables.ts`. That is all for MongoDB.
2. Add it to `sql/schema.ts` for SQLite and Postgres. `CREATE TABLE IF NOT EXISTS` does not change a table that exists.
3. When it is not found by its key, add an index: in `sql/schema.ts`, and in `INDEXES` of `databases/mongo.ts`.

**Another task tracker**: [Add a provider](architecture.md#add-a-provider). Another sign-in method, mail service or database: one file and one line in the list next to it.

## Test with another database

The tests use SQLite. A change in `storage/` must also pass on the others:

```sh
docker run -d --rm --name test-postgres -p 5432:5432 -e POSTGRES_PASSWORD=test postgres:18.6
TEST_DATABASE=postgres://postgres:test@127.0.0.1:5432/postgres bun run test apps/server

docker run -d --rm --name test-mongo -p 27017:27017 --ulimit nofile=64000:64000 --tmpfs /data/db mongo:7.0.50 --replSet rs0 --bind_ip_all
docker exec test-mongo mongosh --quiet --eval 'rs.initiate({ _id: "rs0", members: [{ _id: 0, host: "127.0.0.1:27017" }] })'
TEST_DATABASE='mongodb://127.0.0.1:27017/?directConnection=true' bun run test apps/server
```

## Good to know

- An issue that was just created has a temporary id until the tracker answers. `store.realId` and the server translate it. Do not store it anywhere else.
- `task.placements` can be empty: a sub-issue, or an issue without a project. For the fields use `fieldsOf` in `packages/lists/src/inherited-fields.ts`, not the placements.
- Ids are unique across workspaces, except for people: one person of a tracker can be in two of its workspaces. Ask `store.workspaceOf` and `store.isIn`, and never compare with one id of the user, use `store.userIds`.
- An action on a row applies to the selection when the row is selected. Use `idsWithSelection` in `targets.ts`.
- For a field with several values, change one option with `setPropertyOption`. Writing the whole list to several issues overwrites what each of them had.
- What must survive a reload goes through `apps/web/src/ui/storage.ts`: `storedFlag` for the browser, `keptInTab` for the tab.
- A list, a board or a page that scrolls uses `useScrollMemory`.
- Subscribe with `useQuery` to the kinds of records that you read and select as little as possible. A row must not render again because of another one.
- The server sends `apps/web/dist`, so after a change of the web app a build and a reload are enough. A change of the server needs a restart.

## Test

- `bun run test` starts the real server against the simulated Asana. `apps/server/src/testing/harness.ts` gives a client and the `World`, where a test changes and checks what is in the tracker.
- `bun run test:browser` does the same with a browser. `e2e/stack.ts` gives `app`, `stack.world`, `stack.project`, and `stack.code` for pull requests. Find elements by role and name, and wait for a state, never for a time.
- Look at a change of the UI in the demo, in light and dark, in a wide and a narrow window. `PORT=4900 bun run demo` runs a second one.
- With a `.env`, `bun run dev` and `bun run start` work on a real workspace, and every edit there is real. Try things in the demo.
