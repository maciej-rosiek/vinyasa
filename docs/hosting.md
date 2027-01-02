# Run it for your organization

Vinyasa is one server with one database. You need a machine with Docker, and an address with HTTPS.

## 1. Settings

Copy `.env.example` to `.env` and set `ORIGIN` to the address that people open, for example `https://vinyasa.example.com`.

## 2. Task tracker

Connect it as its page describes: [Asana](providers/asana.md). Without one, people create workspaces in the [built-in tracker](providers/vinyasa.md). Both work at the same time. `OWN_WORKSPACES=0` turns the built-in one off.

## 3. Sign-in

Choose how people sign in. Several ways can be on at once.

- [Okta, Auth0 and other OpenID Connect issuers](configuration.md#okta-auth0-and-other-openid-connect-issuers)
- [Google and GitHub](configuration.md#google-and-github)
- [A link by mail](configuration.md#a-link-by-mail)
- The task tracker itself

`SIGNUP_ALLOW` limits [who may sign in](configuration.md#who-may-sign-in), for example to the addresses of your company. Everybody then connects their own account in the task tracker, and sees only what that account may see.

## 4. Start

```sh
docker run -d --name vinyasa --restart unless-stopped --env-file .env -p 4800:4800 -v vinyasa:/data ghcr.io/vinyasa-org/vinyasa:latest
```

`latest` is the newest tested state of `main`, for x86 and ARM. Each one also has a tag with its commit, for example `sha-1a2b3c4`, and a release has its version, for example `1.2.3`. To build the image yourself, run `docker build -t vinyasa .` and use `vinyasa` as its name.

Put a reverse proxy with HTTPS in front of port 4800. It must pass WebSockets, or people see the changes of others late.

Pass all paths to Vinyasa. [Coding agents](agents.md) use `/mcp`, `/oauth` and `/.well-known`, and a sign-in page in front of these paths would lock them out.

## Pull requests

Optional: [GitHub](code-hosts/github.md) shows pull requests on issues. An owner of your GitHub organization registers and installs an app. Everybody then connects their own account, so nobody sees a repository that they cannot read on GitHub.

## Coding agents

People can connect agents that work under their name. This is on by default. Before you open it to everybody, decide:

- Who sees the agents of all people: `ADMINS`.
- Which apps may connect: `AGENT_APPS`.
- If people may create access tokens: `AGENTS=oauth,tokens`. To turn agents off, set `AGENTS=`.
- With Okta, Auth0 or a similar service, set `OPENID_<NAME>_RECHECK=1`, so that agents stop when somebody leaves.

The settings: [Coding agents](configuration.md#coding-agents). How the access is protected: [For administrators](agents.md#for-administrators).

For an agent, "today" in a filter is the day of the server. Set `TZ`, for example `TZ=Europe/Berlin`, when that matters.

## Database

The data is in one SQLite file in the volume `vinyasa`. That is right for most teams. To use Postgres or MongoDB, set `DATABASE_URL` and `SECRET`, see [Database](configuration.md#database). With `OWN_WORKSPACES=0` the volume is not needed then: leave out `-v vinyasa:/data`. Otherwise keep it, because it has the files of the built-in workspaces.

## Backup

The issues of a connected tracker live there. Only Vinyasa has the [built-in workspaces](providers/vinyasa.md) with their issues and files, the saved views, the favorites, the project settings, the connections of the people and their agents. Stop the server and copy the whole volume, or back up the Postgres or MongoDB database together with `SECRET` and the folder `files` of the volume. Without the key, everybody has to connect their account again.

## Update

```sh
docker pull ghcr.io/vinyasa-org/vinyasa:latest
docker rm -f vinyasa
```

Then start it again as above. The data stays in the volume.

## Limits

- Run one server. Two may overlap for a moment during an update with Postgres or MongoDB, but not for longer: the people on one do not see the changes of the other at once.
- Completed issues older than 90 days are not loaded. The search still finds them. `COMPLETED_HISTORY_DAYS` changes the number.
- Each task tracker has limits of its own: [Asana](providers/asana.md#limits).
