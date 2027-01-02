# The built-in tracker

Vinyasa can keep issues itself. A workspace on your server needs no other task tracker. Use it alone, with a small team, or next to the trackers that you already have.

## Create a workspace

1. Click the name of your workspace and open **Workspaces**.
2. Give the new workspace a name. The **Issue key** is optional. With `MAP`, the issues are `MAP-1`, `MAP-2` and so on. You cannot change it later.
3. Press **Create workspace**, then **New project** on the **Projects** page.

When you have no workspace yet, Vinyasa asks for it after the sign-in.

## Invite people

**Settings** of the workspace has **Invite people**. Vinyasa sends the invitation when the server [sends mail](../configuration.md#a-link-by-mail). If not, it shows a link that you pass on yourself.

An invitation is for one address, works once, and ends after 14 days. The person must sign in with that address. `SIGNUP_ALLOW` must let the address in too.

| | Member | Admin | Owner |
| --- | --- | --- | --- |
| Work with issues, labels and the projects that they see | yes | yes | yes |
| Rename the workspace, invite and remove members | | yes | yes |
| Manage every project that they see | | yes | yes |
| Choose the admins, hand the workspace over, delete it | | | yes |

When a person leaves, their issues stay without an assignee, and their projects go to the owner.

## Projects

Everybody in the workspace sees a project, unless it is **private**. Only its members see a private one. Even the owner of the workspace does not see it without being a member.

The settings of a project have its lead, its members, its health, its dates and its statuses. Each status has a kind, such as started or done. When you remove a status, its issues move to another status of the same kind.

When you delete a project, the issues that are only in this project are deleted too.

## What is different from a connected tracker

- There are no fields of your own. An issue has a status, a person, a priority, an estimate, dates, labels, blockers and files.
- A file can have up to 25 MB.
- All completed issues are loaded, not only the ones of the last months.
- The issues exist only on your server. [Back up](../hosting.md#backup) the database and the files.

## Settings

| Variable | Default | Meaning |
| --- | --- | --- |
| `OWN_WORKSPACES` | `1` | `0` stops people from creating workspaces here. The ones that exist go on |
