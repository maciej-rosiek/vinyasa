# Getting started

You need [Bun](https://bun.com) 1.5 or newer.

```sh
git clone https://github.com/vinyasa-org/vinyasa.git
cd vinyasa
bun install
```

## The demo

```sh
bun run demo
```

Open <http://localhost:4800> and choose "Open the demo workspace".

The issues, projects and people are made up. The tracker behind it is simulated and runs on your computer, so you can change and delete what you like.

Some things to try:

1. Press `J` and `K` to move through a list, then `S` to change a status.
2. Press `Ctrl K` and type a word from any issue.
3. Press `X` on a few issues, then `A` to give them all to one person.
4. Press `Ctrl Z` to take it back.
5. Open **Reviews**, connect the simulated GitHub, and review and merge a pull request.
6. Open **Workspaces** in the menu at the top left, and create a workspace of your own next to the simulated Asana.
7. Press `Ctrl Shift B` to see the list as a board, and drag a card.

## Your own workspace

1. Copy `.env.example` to `.env`.
2. To use your task tracker, connect it as its page describes: [Asana](providers/asana.md). To keep your issues in Vinyasa, choose a [way to sign in](configuration.md#sign-in-methods) and create a workspace in the [built-in tracker](providers/vinyasa.md).
3. Build the app and start the server:

```sh
bun run build
bun run start
```

Open <http://localhost:4800> and sign in. The first load takes a while in a large workspace. After that, only changes are loaded.

> [!IMPORTANT]
> In a connected workspace, what you change here changes in the task tracker for everybody.

## Next

- [Using Vinyasa](using-vinyasa.md)
- [Run it for your organization](hosting.md)
