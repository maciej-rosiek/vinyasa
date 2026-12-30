<p align="center">
  <img src="apps/web/public/icon.svg" width="72" height="72" alt="" />
</p>

<h1 align="center">Vinyasa</h1>

<p align="center">
  A fast, keyboard-first client for the task tracker that you already have.
</p>

<p align="center">
  <a href="https://vinyasa-org.github.io">Homepage</a> ·
  <a href="docs/README.md">Documentation</a> ·
  <a href="docs/getting-started.md">Try the demo</a>
</p>

Your organization keeps its task tracker as the place where the work lives. Vinyasa puts a calm, quick app on top of it. What you change here shows up there, and the other way around, so nobody has to switch.

> [!NOTE]
> This is an early version. Try it on a test workspace first.

## What you get

- **No waiting.** Lists, filters and search answer at once, and so does every change that you make.
- **Lists and boards.** Group, sort and filter them, drag issues around, change many at once, and save the views that you use often.
- **The keyboard for everything.** `Ctrl K` finds any issue or command, `Ctrl Z` takes a change back, `?` shows all shortcuts.
- **Only your projects.** The sidebar has the projects that you work in and your favorites. The others are one search away.
- **An inbox** for what happened on your issues.
- **Your own account.** Everybody acts as themselves, so names, permissions and private projects stay as they are.
- **Bad connections are fine.** Keep working offline. Your changes are sent when you are back.

## Try it

You need [Node](https://nodejs.org) 22.18 or newer and [pnpm](https://pnpm.io). You do not need an account.

```sh
git clone https://github.com/vinyasa-org/vinyasa.git
cd vinyasa
pnpm install
pnpm demo
```

Open <http://localhost:4800> and choose "Open the demo workspace". It has 2,000 made-up issues, and made-up colleagues who change things while you watch.

## Which task trackers work

| Task tracker | |
| --- | --- |
| Asana | Works. [Set it up](docs/providers/asana.md) |
| Jira and others | Not there yet. [Add one](docs/architecture.md#add-a-provider) |

## Documentation

| Page | What is in it |
| --- | --- |
| [Getting started](docs/getting-started.md) | The demo, and your own workspace on your computer |
| [Using Vinyasa](docs/using-vinyasa.md) | Lists, views, projects, the inbox and all shortcuts |
| [Run it for your organization](docs/hosting.md) | A server for everybody, sign-in, updates, backups, limits |
| [Settings](docs/configuration.md) | Every setting |
| [How it works](docs/architecture.md) | For people who want to change the code |

## Contributing

[AGENTS.md](AGENTS.md) has the commands and the rules, for people and for coding agents.

## License

[MIT](LICENSE). Vinyasa is an independent project. It is not affiliated with the task trackers that it connects to.
