# Asana

## Set it up

1. Create an app at <https://app.asana.com/0/my-apps>.
2. Add the redirect URL `ORIGIN/api/connect/asana/callback`, for example `https://vinyasa.example.com/api/connect/asana/callback`.
3. Allow the app all permissions, and the workspaces that should use it.
4. Set `ASANA_ID` and `ASANA_SECRET`.

Everybody then connects their own Asana account.

## Settings

| Variable | Default | Meaning |
| --- | --- | --- |
| `ASANA_ID`, `ASANA_SECRET` | | The Asana app. Redirect URL: `ORIGIN/api/connect/asana/callback` |
| `ASANA_SIGN_IN` | on when nothing else is set up | `1` or `0`. Lets people sign in with Asana itself |
| `ASANA_TOKENS` | on without an Asana app | `1` or `0`. Lets people connect with a personal access token |
| `ASANA_WORKSPACES` | all | The ids of the workspaces that may be used, separated by commas |
| `COMPLETED_HISTORY_DAYS` | `90` | How far back completed tasks are loaded |
| `ASANA_URL` | `https://app.asana.com` | Another address, for tests |
| `DEMO_TOKEN` | | Shows a button that signs in with this token. Only for demos |

Asana does not confirm the email addresses of people. With a restricted `SIGNUP_ALLOW`, use another sign-in method, or limit the server with `ASANA_WORKSPACES`.

## How it maps to issues

| Asana | Vinyasa |
| --- | --- |
| Task, subtask | Issue, sub-issue |
| Section, or a status field | Status. Its kind (backlog, started, done...) comes from its name |
| A status field next to sections that are a workflow | A field shown in every list. The status is called Section then |
| Custom field "Priority" | Priority |
| Number field for points or an estimate | Estimate |
| Tag | Label |
| ID field | Issue key, such as WEB-42 |
| Dependency | Blocked by, blocks |

A project can choose other fields in its settings.

A subtask without a project of its own has the fields of the project of its parent, as in Asana. They can be changed on the sub-issue. A status field is one of its fields then: sections, and so the status of the project, do not exist for such a subtask, and its own status is To do or Done.

## Limits

- Descriptions with embedded objects, or with tables that hold more than text, are shown but can only be edited in Asana, so nothing in them gets lost.
- Portfolios, goals, forms and rules are not shown.

## The simulated Asana

`packages/fake-asana` is a stateful Asana: tasks, sections, fields, events, webhooks with signatures, OAuth. The demo and all tests use it, so the real HTTP client and sync code run in them.

`contract/` keeps it honest. It checks every request that Vinyasa makes and every answer of the simulation against the official OpenAPI description of Asana.
