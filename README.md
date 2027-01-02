<p align="center">
  <img src="apps/web/public/icon.svg" width="72" height="72" alt="" />
</p>

<h1 align="center">Vinyasa</h1>

<p align="center">
  A fast, keyboard-first client for the task tracker that you already have.
</p>

<p align="center">
  <a href="https://vinyasa-org.github.io/vinyasa/">Homepage</a> ·
  <a href="https://vinyasa-org.github.io/vinyasa/docs/">Documentation</a> ·
  <a href="https://vinyasa-org.github.io/vinyasa/docs/getting-started">Try the demo</a>
</p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="apps/site/pictures/list-dark.webp" />
  <img src="apps/site/pictures/list-light.webp" alt="A project of the demo workspace as a list, with the sidebar on the left" />
</picture>

Your organization keeps its task tracker as the place where the work lives. Vinyasa puts a calm, quick app on top of it. What you change here shows up there, and the other way around, so nobody has to switch.

> [!NOTE]
> This is an early version. Try it on a test workspace first.

## What you get

- **No waiting.** Lists, filters and search answer at once, and so does every change that you make.
- **Lists, tables and boards.** Group, sort and filter them by any field, choose the columns, change many issues at once, and share the views that your team needs.
- **The keyboard for everything.** `Ctrl K` finds any issue or command, `Ctrl Z` takes a change back, `?` shows all shortcuts.
- **Pull requests next to the issue.** Read the changes, review, edit and merge, with your own account at [GitHub](https://vinyasa-org.github.io/vinyasa/docs/code-hosts/github).
- **Several workspaces at once.** Your lists, your inbox and the search show the issues of all of them together.
- **No tracker needed.** Create a [workspace in Vinyasa itself](https://vinyasa-org.github.io/vinyasa/docs/providers/vinyasa), for you or a small team, and use it next to the others.
- **Only your projects.** The sidebar has the projects that you work in and your favorites. The others are one search away.
- **An inbox** for what happened on your issues.
- **Your own account.** Everybody acts as themselves, so names, permissions and private projects stay as they are.
- **Bad connections are fine.** Keep working offline. Your changes are sent when you are back.

## How it works

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="apps/site/pictures/how-it-works-dark.svg" />
  <img src="apps/site/pictures/how-it-works-light.svg" alt="You change an issue and see it at once. Vinyasa sends the change to your task tracker in the background, and brings the changes of others back to you." />
</picture>

Your browser has a copy of your issues, so everything you do shows at once. Vinyasa passes your changes on to the task tracker, with your own account, and brings you what others change there. [More about it](https://vinyasa-org.github.io/vinyasa/docs/architecture)

## Try it

You need [Bun](https://bun.com) 1.5 or newer. You do not need an account.

```sh
git clone https://github.com/vinyasa-org/vinyasa.git
cd vinyasa
bun install
bun run demo
```

Open <http://localhost:4800> and choose "Open the demo workspace". It has 2,000 made-up issues, and made-up colleagues who change things while you watch.

## Which task trackers work

| Task tracker | |
| --- | --- |
| Built in | Works. [About it](https://vinyasa-org.github.io/vinyasa/docs/providers/vinyasa) |
| Asana | Works. [Set it up](https://vinyasa-org.github.io/vinyasa/docs/providers/asana) |
| Jira and others | Not there yet. [Add one](https://vinyasa-org.github.io/vinyasa/docs/architecture#add-a-provider) |

## Documentation

| Page | What is in it |
| --- | --- |
| [Getting started](https://vinyasa-org.github.io/vinyasa/docs/getting-started) | The demo, and your own workspace on your computer |
| [Using Vinyasa](https://vinyasa-org.github.io/vinyasa/docs/using-vinyasa) | Lists, views, projects, the inbox and all shortcuts |
| [Coding agents](https://vinyasa-org.github.io/vinyasa/docs/agents) | An MCP server, so that agents can work with your issues |
| [Run it for your organization](https://vinyasa-org.github.io/vinyasa/docs/hosting) | A server for everybody, sign-in, updates, backups, limits |
| [Pull requests from GitHub](https://vinyasa-org.github.io/vinyasa/docs/code-hosts/github) | How to connect it, and who sees what |
| [Settings](https://vinyasa-org.github.io/vinyasa/docs/configuration) | Every setting |
| [How it works](https://vinyasa-org.github.io/vinyasa/docs/architecture) | For people who want to change the code |

## Contributing

[AGENTS.md](AGENTS.md) has the commands and the rules, for people and for coding agents.

## License

[MIT](LICENSE). Vinyasa is an independent project. It is not affiliated with the task trackers that it connects to.
