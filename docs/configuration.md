# Configuration

Vinyasa reads environment variables, or a `.env` file in the folder where it starts. Only `ORIGIN` and one way to reach Asana are needed.

## Server

| Variable | Default | Meaning |
| --- | --- | --- |
| `ORIGIN` | `http://localhost:4800` | The address that people open |
| `ADDRESS`, `PORT` | `127.0.0.1`, `4800` | Where the server listens |
| `DATA` | `data` | The folder of the SQLite database and of the key file |
| `DATABASE_URL` | SQLite in `DATA` | Another database, see [Database](#database) |
| `SECRET` | a key file in `DATA` | Encrypts the Asana tokens in the database. Changing it disconnects everybody |
| `WEBHOOKS` | on with an `https` origin | `1` or `0`. Without webhooks, changes in Asana are polled |
| `SESSION_DAYS` | `30` | How long a sign-in lasts |

## Database

| `DATABASE_URL` | Database |
| --- | --- |
| not set | SQLite, in the file `vinyasa.db` in `DATA`. Nothing to install, right for most teams |
| `postgres://user:password@host:5432/vinyasa` | Postgres 14 or newer, also hosted. Add `?sslmode=require` when the server needs TLS |
| `sqlite:/path/to/file.db` | SQLite in another file |

Vinyasa creates its tables when it starts. With `DATABASE_URL`, `SECRET` must be set too, because the key file does not move with the database.

Changing the database does not copy the data. Asana content is synced again. People sign in again, and their saved views, favorites and project settings start empty.

To add a database to the code, write one file in `apps/server/src/storage/databases/` and add it to the list in `index.ts`. It must understand `ON CONFLICT` and `RETURNING`.

## Asana

| Variable | Default | Meaning |
| --- | --- | --- |
| `ASANA_ID`, `ASANA_SECRET` | | The Asana app. Redirect URL: `ORIGIN/api/connect/asana/callback` |
| `ASANA_SIGN_IN` | on when nothing else is set up | `1` or `0`. Lets people sign in with Asana itself |
| `ASANA_TOKENS` | on without an Asana app | `1` or `0`. Lets people connect with a personal access token |
| `ASANA_WORKSPACES` | all | The ids of the workspaces that may be used, separated by commas |
| `COMPLETED_HISTORY_DAYS` | `90` | How far back completed tasks are loaded |
| `ASANA_URL` | `https://app.asana.com` | Another address, for tests |
| `DEMO_TOKEN` | | Shows a button that signs in with this token. Only for demos |

## Who may sign in

`SIGNUP_ALLOW` is a list of addresses and domains, for example `@example.com,ada@partner.example`. The default `*` lets everybody in who can sign in. A person still sees only what their own Asana account may see.

With a restricted list, an address counts only when the sign-in method confirms it. Asana does not confirm addresses, so use another method together with a restricted list, or limit the server with `ASANA_WORKSPACES`.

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

Redirect URL: `ORIGIN/api/sign-in/with/<name>/callback`, with the name in lowercase.

### Google and GitHub

| Variable | Redirect URL |
| --- | --- |
| `GOOGLE_ID`, `GOOGLE_SECRET` | `ORIGIN/api/sign-in/with/google/callback` |
| `GITHUB_ID`, `GITHUB_SECRET` | `ORIGIN/api/sign-in/with/github/callback` |

`GITHUB_URL` is the address of a GitHub Enterprise server.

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
