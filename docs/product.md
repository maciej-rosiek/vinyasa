# What we are building

For people and coding agents who change Vinyasa. It says what the product is, what we decided and why, and what is open. What it does today, seen by a user: [Using Vinyasa](using-vinyasa.md).

## The idea

An organization has a task tracker, and it stays the place where the work lives. Its people want a faster and calmer app. Vinyasa is that app, and speed is the main reason to use it: a client on top of the tracker that they already have, with sync in both directions. Nobody has to migrate, and colleagues who stay in the tracker see no difference.

Who has no tracker, or wants a place of their own next to it, creates a workspace in Vinyasa itself: for one person or a small team. All workspaces of a person, from every tracker, show together in the same lists.

It is open source and made for any organization, not for one.

## Principles

When two of them conflict, the higher one wins.

1. **Lose nothing.** The tracker holds real work. What cannot be translated without loss is shown, but is not editable. A bulk edit changes only what the person chose and keeps the other values of each issue.
2. **Ultra fast.** Every click and key answers at once, also with thousands of issues and a slow tracker. Every read comes from the copy in the browser, and every change shows before the server knows about it. No spinner for something that is already known. A feature that makes the app feel slower is not finished. See [Speed](#speed).
3. **Everything stays where it was.** Back, reload and opening an issue keep the place in the list, the open sub-issues, the filters and the width of the panels. Nothing on the screen jumps.
4. **Calm first, power one step away.** The first look is simple. Complex filters, sub-groups and columns are there for those who open them. Rare controls show on hover, empty fields are hidden.
5. **The keyboard reaches everything.** The mouse too.
6. **Agree with the tracker.** When Vinyasa and the tracker show different things for one issue, Vinyasa is wrong.
7. **Simple before complete.** A small version that works beats a perfect one. No setting where a good default is enough.

## Speed

The goals, on a usual laptop with a project of 2,000 issues:

| What | Goal |
| --- | --- |
| A key, a click, a menu, a change of an issue | Visible in the next frame, at most 50 ms |
| Opening an issue, a list or a view that is already in the browser | At most 100 ms, without a spinner |
| Scrolling and dragging | 60 frames per second |
| Filter, grouping and search in a list | At most 100 ms for each letter |

How the code keeps them:

- The screen never waits for the network. Only what the browser does not have yet may load, and the rest of the page is usable meanwhile.
- Long lists show only the rows in view. A row subscribes only to its own record.
- No animation that a person has to wait for.
- A new dependency in the web app must be worth its size. Load what is rarely used only when it is needed.

## Words

The code and the app use the same words for all trackers.

| Word | Meaning |
| --- | --- |
| Workspace | The issues, projects and people of one tracker. A person can have several open at the same time |
| Issue (`Task` in the code) | A piece of work. A sub-issue is an issue with a parent |
| Placement | An issue in one project, with its status and position there. An issue can have several, or none |
| Status, status kind | A project has its own statuses. The kind (triage, backlog, unstarted, started, completed, canceled) is the same everywhere |
| Property | A field that a project defines, "Field" in the app |
| Source | What a list shows before the filter: a project, my issues, all issues |
| Display | Layout, grouping, ordering, filter and columns of a list |
| View | A source and a display, saved under a name, private or shared |
| Command | A change that a person makes |
| Provider | The adapter to one task tracker. The built-in provider keeps the issues in our own database |
| Code host | The adapter to one service with pull requests |
| Agent | A program that works with the issues of one person through MCP, for example a coding agent |
| Replica | The copy of a workspace: on the server for all its people, in the browser for one person |
| Home | One more replica for each person, for what belongs to no workspace: their pull requests |

## Decisions

| Decision | Why |
| --- | --- |
| The tracker is the source of truth, our database is a mirror that can be rebuilt | No migration, no second truth |
| The built-in tracker is a provider like the others, with its own tables behind the same port | The rest of the app stays the same for all trackers, and the mirror can still be rebuilt |
| The built-in tracker is for one person and small teams | An organization with a tracker keeps it. Fields of their own, automation and teams inside of a workspace stay out |
| The workspaces of a person are joined in the browser. Each has its own copy, its own outbox and its own connection | The server never mixes the access of two accounts, and a tracker that is down stops only its own workspace |
| An issue stays in its workspace. People, labels, projects and blockers of another one cannot be added to it | Each tracker knows only its own |
| People come into a built-in workspace only by an invitation to their address | Signing in to the server must not open the work of others |
| An agent works only in the workspaces that the person chose for it | A workspace that a person opens later is not part of what they approved |
| Views, favorites and project settings live only in Vinyasa | Trackers have no fitting place for them. With the connections of the people and the built-in workspaces, this is the only data that a backup must save |
| Everybody uses their own account in the tracker, there is no bot account | Names, permissions and private projects stay right |
| Sign-in is separate from the connection to the tracker | An organization has its own identity service |
| Providers, sign-in methods, mail services and databases are adapters | Each organization has others. Asana is only the first provider |
| The database port has no SQL. It offers a few operations on typed tables | An organization runs the database that it already has, also one without SQL, and a feature is written once |
| A shared view is open for everybody to filter and sort. Changes stay with the person until they press **Save for everyone** | People can look around without breaking the view of the team |
| The owner of a view chooses if others may change it too | Both kinds of teams exist |
| Tables are a layout of the same issues, not a spreadsheet of its own | Every cell syncs back |
| A filter joins conditions with "and" or "or", and a group of conditions always joins the other way | Covers real questions without an editor for nested brackets |
| A sub-issue without a project has the fields of the project of its nearest parent | The tracker does the same |
| When a project has both a workflow of sections and a field named Status, the lists group by section and show the field in every row | The tracker shows both, and people mean the field when they say status |
| Development and tests run against a simulated Asana | Nobody needs an account, and the real client and sync code run |
| Coding agents get their access from Vinyasa, after a person approved it. The identity service of the organization only signs people in | Agents must follow the permissions of the person in the tracker, and nobody has to register each agent there |
| An agent works as a person, never as itself | The same reason as for the missing bot account |
| Access tokens are off until the server allows them, and always end | A copied token works for everybody who has it |
| Agents cannot delete | It cannot be taken back in every tracker, and an agent can be wrong |
| Pull requests need the own account of each person at the code host, and are asked for with their token only | Access to the tracker must never give access to code. The security rules of the organization stay in one place |
| The text of code and discussions is not stored on the server | Less to protect, and it is always current |
| A pull request finds its issue by the link in its description | People already write it, and nobody has to learn a new habit |
| Merging does not change the status of an issue | The tracker has its own rules for that, and a wrong guess would change real work |
| Bun runs the server, installs the packages and runs the scripts | One tool, and `.ts` files without a build |

## Not planned

- Moving issues from one tracker to another.
- Portfolios, goals, forms and automation rules.
- Native mobile and desktop apps. The web app must work in a narrow window.
- Several servers for one database.

## Known gaps

- Sub-groups on a board are not aligned as rows across the columns.
- Long lists of labels are cut off in tables.
- The menu of actions for selected issues has only the status field of the project. The other fields change through their labels in a row or the cells of a table.
- Screen readers do not announce a move with the arrow keys.
- The header of a shared view with unsaved changes is crowded.
- A sub-issue without a project has only the statuses To do and Done of its own, also when its project uses a status field. That field is shown among its fields.
- A person who is in two workspaces with two accounts is two people in the groups and the menus. "Me" means both.
- A view that is not of a project belongs to the first open workspace, and is shared with its people.
- The built-in tracker sends all completed issues to the browser, and the key of its issues cannot change.

- Pull requests: no expanding of lines around a change, no comments on several lines, no marks inside of a changed line, no notifications in the inbox, no button to update a branch, no request to a new team.
- A merge is not optimistic: the button waits for the answer of the code host.

Remove a gap here when you close it. Add one when you leave it open on purpose.
