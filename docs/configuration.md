# Configuration

Vinyasa reads environment variables, or a `.env` file in the folder where it starts. Only `ORIGIN` and a way to sign in are needed.

## Server

| Variable | Default | Meaning |
| --- | --- | --- |
| `ORIGIN` | `http://localhost:4800` | The address that people open |
| `ADDRESS`, `PORT` | `127.0.0.1`, `4800` | Where the server listens |
| `DATA` | `data` | The folder of the SQLite database, of the key file and of the files in built-in workspaces |
| `DATABASE_URL` | SQLite in `DATA` | Another database, see [Database](#database) |
| `SECRET` | a key file in `DATA` | Encrypts the tokens of the task tracker in the database. Changing it disconnects everybody |
| `WEBHOOKS` | on with an `https` origin | `1` or `0`. Without webhooks, changes in the task tracker are polled |
| `SESSION_DAYS` | `30` | How long a sign-in lasts |

## Database

| `DATABASE_URL` | Database |
| --- | --- |
| not set | SQLite, in the file `vinyasa.db` in `DATA`. Nothing to install, right for most teams |
| `postgres://user:password@host:5432/vinyasa` | Postgres 14 or newer, also hosted. Add `?sslmode=require` when the server needs TLS |
| `mongodb://user:password@host:27017/vinyasa` | MongoDB 7 or newer, also `mongodb+srv://`. It must be a replica set, one member is enough |
| `sqlite:/path/to/file.db` | SQLite in another file |

For MongoDB, without a name in the address the database is `vinyasa`. Add `?authSource=admin` when the user was created in `admin`. The user needs the role `readWrite` on the database of Vinyasa. The tests run on MongoDB itself. Services that only speak its protocol, such as Amazon DocumentDB and Azure Cosmos DB, are not tested.

Vinyasa creates its tables when it starts. With `DATABASE_URL`, `SECRET` must be set too, because the key file does not move with the database. Make one with `openssl rand -base64 32` and keep it as long as the database.

> [!WARNING]
> Changing the database does not copy the data. [Built-in workspaces](providers/vinyasa.md) are not in the new database.

The issues of a connected tracker are synced again. People sign in again, and their saved views, favorites and project settings start empty.

To add a database to the code, write one file in `apps/server/src/storage/databases/` and add it to the list in `index.ts`. When it understands `ON CONFLICT` and `RETURNING`, it can use the SQL that is there. Without SQL, take `mongo.ts` as the example. It needs transactions.

## Task tracker

Each provider has its own settings: [Asana](providers/asana.md#settings).

`OWN_WORKSPACES` is on by default: people can create workspaces that live on this server, in the [built-in tracker](providers/vinyasa.md). `0` turns that off.

To run only the built-in tracker, set no Asana app and `ASANA_TOKENS=0`, and choose a [sign-in method](#sign-in-methods).

## Pull requests

Optional: `GITHUB_APP_ID`, `GITHUB_APP_SECRET` and `GITHUB_APP_WEBHOOK_SECRET` show pull requests on issues, see [GitHub](code-hosts/github.md).

## Who may sign in

`SIGNUP_ALLOW` is a list of addresses and domains, for example `@example.com,ada@partner.example`. The default `*` lets everybody in who can sign in. A person still sees only what their own account in the task tracker may see.

With a restricted list, an address counts only when the sign-in method confirms it. A task tracker may not confirm addresses, so use another method together with a restricted list.

The list counts when somebody signs in. A person who is taken off it keeps the current session until `SESSION_DAYS`, and an access token until its end. To stop somebody sooner, close the account with [`RECHECK`](#okta-auth0-and-other-openid-connect-issuers) on, or let an administrator disconnect the [agents](agents.md).

Sign-ins with the same confirmed address belong to the same person.

## Sign-in methods

Each method is on when its variables are set.

### Okta, Auth0 and other OpenID Connect issuers

Choose a name (letters and digits) and set the variables with it. You can add several.

| Variable | Meaning |
| --- | --- |
| `OPENID_<NAME>_ISSUER` | For example `https://example.okta.com` or `https://example.eu.auth0.com` |
| `OPENID_<NAME>_ID`, `OPENID_<NAME>_SECRET` | The client |
| `OPENID_<NAME>_LABEL` | The text on the button. Default: the name |
| `OPENID_<NAME>_TRUST_EMAIL` | `1` when the issuer does not send `email_verified`, but you trust its addresses |
| `OPENID_<NAME>_RECHECK` | `1` to ask the issuer every hour if the account is still active |

Redirect URL: `ORIGIN/api/sign-in/with/<name>/callback`, with the name in lowercase.

With `RECHECK`, Vinyasa signs a person out and stops their [agents](agents.md) within about an hour after the company closes the account. It needs refresh tokens: allow the grant type **Refresh Token** for the app in Okta, or **Allow Offline Access** for the API and the grant type in Auth0. When the issuer cannot be reached, nobody is signed out. Without `RECHECK`, a session and the agents of a person last until `SESSION_DAYS` after the last sign-in.

### Google and GitHub

| Variable | Redirect URL |
| --- | --- |
| `GOOGLE_ID`, `GOOGLE_SECRET` | `ORIGIN/api/sign-in/with/google/callback` |
| `GITHUB_ID`, `GITHUB_SECRET` | `ORIGIN/api/sign-in/with/github/callback` |

`GITHUB_URL` is the address of a GitHub Enterprise server, for the sign-in and for [pull requests](code-hosts/github.md).

### A link by mail

A link works once, for 15 minutes. `MAIL` chooses the service that sends it.

| `MAIL` | `MAIL_URL` | `MAIL_KEY` |
| --- | --- | --- |
| `smtp` | `smtps://user:password@mail.example.com` | |
| `resend` | optional | The API key |
| `postmark` | optional | The server token |
| `webhook` | Your own address | Optional, sent as a bearer token |

`MAIL_FROM` is the sender, for example `Vinyasa <vinyasa@example.com>`.

`webhook` is for every other service, and for your own mail design. It gets a `POST` with this JSON and answers with a 2xx status:

```json
{ "from": "...", "to": "...", "subject": "...", "text": "...", "link": "https://..." }
```

To add a service to the code, write one file in `apps/server/src/mail/` and add it to the list in `index.ts`.

## Coding agents

How they connect and what they can do: [Coding agents](agents.md).

| Variable | Default | Meaning |
| --- | --- | --- |
| `AGENTS` | `oauth` | How agents get access. `oauth`: a person approves the app in the browser. `tokens`: people create access tokens. `oauth,tokens`: both. Empty: agents cannot connect |
| `AGENT_APPS` | `*` | The hosts of the apps that may connect, for example `claude.ai,localhost`. An app with a published description counts by the host of the description, another one by the addresses that it returns to |
| `ADMINS` | nobody | The addresses of the people who see and disconnect the agents of everybody. The sign-in method must confirm the address |

An agent that a person approved also stops `SESSION_DAYS` after the last sign-in of that person, unless the company account is [checked every hour](#okta-auth0-and-other-openid-connect-issuers). After the next sign-in it goes on.
