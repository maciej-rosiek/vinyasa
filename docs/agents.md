# Coding agents

A coding agent can work with your issues through Vinyasa: find them, read them, create and change them, and put them in order. It uses the Model Context Protocol (MCP), which Claude Code, Codex, Cursor and others understand.

An agent works as you. It sees what you see, and its changes appear under your name, also in the task tracker.

## Connect one

Open **Connected agents** in the menu at the top left. It shows the address of the MCP server, `ORIGIN/mcp`. Add it to your agent, for example in Claude Code:

```sh
claude mcp add --transport http vinyasa https://vinyasa.example.com/mcp
```

The agent then opens a page of Vinyasa in your browser. It says which app asks and where your answer goes. Choose the workspaces where it may work, and **Read** or **Read and change**, and press **Connect**. A workspace that you open later is not included: connect the agent again to add it.

An app with a published description shows the host that it belongs to. Another app chose its name itself, and the page says so. Continue only when you started the connection yourself.

## What it can do

| Tool | What it does |
| --- | --- |
| `search_issues` | Finds issues by words in the title or by key, also old completed ones |
| `get_issue` | Description, fields, comments, sub-issues in their order, blockers, pull requests |
| `list_issues` | The issues of a project, of a saved view or of you, with the filter, the groups and the order that you see |
| `list_views`, `list_projects`, `get_project` | The views, the projects, and the statuses and fields of one project. `statusesAreCalled` says that its statuses are sections and that its status field is separate |
| `find_people`, `find_labels` | People and labels by name |

With **Read and change** also:

| Tool | What it does |
| --- | --- |
| `create_issues` | Creates one issue, or a whole tree of issues and sub-issues in one call |
| `update_issues` | Changes the status, the person, dates, labels, fields and descriptions of up to 50 issues |
| `move_issues` | Puts issues above or below another one, or at the top or the bottom. Moves them below a parent, out of it, to another project or to another status. Several issues keep the given order |
| `add_comment` | Writes a comment, also with mentions |

No tool deletes anything. Descriptions and comments are Markdown for the agent. A description that Markdown cannot hold without loss cannot be replaced by it.

## Disconnect

**Connected agents** lists your agents with their last use. **Disconnect** ends the access at once. Below is a list of everything that agents changed, for one year.

A connection that nobody uses for 30 days ends by itself.

## Access tokens

Some scripts and agents cannot open a page to ask you. When the server allows it, create a token on the same page and send it as a bearer token:

```sh
claude mcp add --transport http vinyasa https://vinyasa.example.com/mcp --header "Authorization: Bearer <token>"
```

A token is shown once and ends after 90 days at the latest. Whoever has it has your access, so keep it out of repositories and chats.

## For administrators

| Setting | Use |
| --- | --- |
| [`AGENTS`](configuration.md#coding-agents) | Turns the approval by people (`oauth`), access tokens (`tokens`), both or nothing on |
| [`AGENT_APPS`](configuration.md#coding-agents) | Limits which apps may connect |
| [`ADMINS`](configuration.md#coding-agents) | The people who see and disconnect the agents of everybody |
| [`OPENID_<NAME>_RECHECK`](configuration.md#okta-auth0-and-other-openid-connect-issuers) | Ends sessions and agents when the company closes an account |

Vinyasa issues the tokens of the agents itself. Okta, Auth0 or another service stays the way in which people sign in, and needs no setting for each agent.

How the access is protected:

- An app must prove with PKCE that it is the one that asked, and gets its answer only at an address that it registered.
- An access token lasts one hour. Its refresh token changes with each use. When an old one comes back, somebody may have copied it, and the connection ends.
- The database has only hashes of the tokens.
- An agent never gets the token of the task tracker.
- Agents stop when the person loses the connection to the task tracker, and when `AGENT_APPS` no longer has their app.
- An administrator sees which agents others use and what kind of change they made, but not the titles of the issues.

Issues are written by many people, and a text in one can try to give orders to an agent. Vinyasa tells the agent to treat them as information, but no server can guarantee that it does. Choose **Read** for an agent that works without somebody watching it.
