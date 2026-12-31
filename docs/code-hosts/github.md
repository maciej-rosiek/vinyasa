# GitHub

With a GitHub App, people see the pull requests of an issue in Vinyasa. They read the changes, review, edit and merge there. How it looks: [Pull requests](../using-vinyasa.md#pull-requests).

## Who sees what

Everybody connects their own GitHub account. Vinyasa asks GitHub with the token of that person, for every read and every write.

- Access to an issue gives no access to its pull requests. A person sees a pull request only when their own GitHub account can read its repository. For others nothing of it appears, not even its number on the issue.
- Only repositories where the app is installed are visible, also for people who can read more on GitHub.
- What a person does carries their name on GitHub. The rules of the repository apply: required reviews, required checks, protected branches.
- Vinyasa asks GitHub every 5 minutes which repositories a person can still read, and hides the others.
- The database keeps the titles, states, branches and people of pull requests. Changes, descriptions and comments are read when somebody opens a pull request, and are not stored on the server.
- **Reviews**, `...`, **Disconnect** removes the token of a person.

## Set it up

The app belongs to the organization whose repositories you want to see. Its owner holds its secrets, so register your own and do not use one of somebody else.

1. Open this address as an owner of the organization. Replace `ORGANIZATION` and both `https://vinyasa.example.com`.

   ```text
   https://github.com/organizations/ORGANIZATION/settings/apps/new?name=Vinyasa&url=https://vinyasa.example.com&callback_urls[]=https://vinyasa.example.com/api/code-host/callback&public=false&webhook_active=false&pull_requests=write&contents=write&checks=read&statuses=read
   ```

   It fills in the form. The name must be free on all of GitHub, so add the name of your organization to it.
2. Create the app. Copy the **Client ID** into `GITHUB_APP_ID`, generate a client secret and copy it into `GITHUB_APP_SECRET`.
3. Choose **Install App** and select the repositories.
4. Restart Vinyasa. People open **Reviews** and press **Connect GitHub**.

A few minutes after somebody connected, the pull requests of the last 180 days are there.

### Permissions

| Permission | Why |
| --- | --- |
| Pull requests: read and write | Lists, comments, reviews, titles, labels, reviewers |
| Contents: read and write | GitHub asks for it to merge and to resolve a discussion. With read only, everything else works and there is no merge button |
| Checks, Commit statuses: read | The result of the checks |

An organization with SAML single sign-on also needs an active single sign-on session when a person connects. If repositories are missing, sign in to the organization on GitHub, disconnect and connect again.

### Webhooks

Without webhooks, Vinyasa asks GitHub every 20 seconds. With them, changes appear within a second or two, and it asks less. GitHub must be able to reach the server.

1. In the settings of the app, activate the webhook with the URL `ORIGIN/api/code-host/webhook` and a long random secret. Set the same secret as `GITHUB_APP_WEBHOOK_SECRET`.
2. Under **Permissions & events**, subscribe to: Pull request, Pull request review, Pull request review comment, Pull request review thread, Issue comment, Check suite, Status.

## Settings

| Variable | Meaning |
| --- | --- |
| `GITHUB_APP_ID`, `GITHUB_APP_SECRET` | The client ID and the client secret of the GitHub App. Callback URL: `ORIGIN/api/code-host/callback` |
| `GITHUB_APP_WEBHOOK_SECRET` | The secret of the webhook, when you use one |
| `GITHUB_URL` | The address of a GitHub Enterprise server. Default: `https://github.com` |

These are not `GITHUB_ID` and `GITHUB_SECRET`, which let people [sign in with GitHub](../configuration.md#google-and-github).

## How a pull request finds its issue

By the link of the issue in the description of the pull request. Several links connect it to several issues. Nothing is written to the task tracker, and merging does not change the status of the issue.

## Limits

- A pull request shows up to 1,000 files. For a binary or very large file GitHub sends no text.
- Lines around a change cannot be expanded, and a comment belongs to one line.
- Teams that were asked for a review stay, but new ones are asked on GitHub.
- A branch that is behind is updated on GitHub.
- There are no notifications about pull requests in the inbox. The number at **Reviews** counts the ones that wait for you.
- GitHub Enterprise and SAML single sign-on follow the documentation of GitHub, but were not tried on a real one.

## The simulated GitHub

`packages/fake-github` is a stateful GitHub: repositories with readers, pull requests, reviews, checks, merges, webhooks with signatures, OAuth. The demo and the tests use it. It answers GraphQL queries, so the queries of Vinyasa run as they are.
