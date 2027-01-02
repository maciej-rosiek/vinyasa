# Using Vinyasa

## Find something

`Ctrl K` opens the command menu. Type a part of a title or a key such as `WEB-42` to open an issue, the name of a project to go there, or what you want to do.

## Workspaces

You can have several workspaces open at the same time, from a task tracker and from Vinyasa itself. My issues, all issues, the inbox, the search and your views show them together. The sidebar lists your projects by workspace.

Click the name at the top left and open **Workspaces** to:

- create a workspace that lives on this server, alone or with a team. [More about it](providers/vinyasa.md)
- connect your account in a task tracker, or open another workspace of it
- close a workspace. It disappears from your lists, and nothing in it changes. You can open it again.

An issue stays in its workspace. The menus show only the people, labels and projects of the same one. In the window for a new issue, the project decides the workspace.

When the connection to a tracker ends, its issues stay visible, and the sidebar asks you to connect it again. Your changes wait until then.

## Lists and boards

**My issues**, **All issues** and every project show their issues as a list, a table or a board. `Ctrl Shift B` switches between list and board.

- **Display options** (`Shift V`) choose the layout (list, table or board), the grouping and one more grouping inside it, the ordering and a second one for what is equal, which completed issues you see, and which fields a row or a card shows. The fields of your projects are there too.
- **Filter** (`F`) narrows the list. See below.
- **Save as view** appears once you change a filter or the display. It keeps both under a name.

`Ctrl Z` also takes back a change of the filters or the display.

The arrow at the top left of an issue goes back to the list that you came from, and `Esc` goes one step back.

When you come back from an issue or reload the page, a list is as you left it: the same place, the same open sub-issues and closed groups, and the same search.

### Sub-issues

An issue with sub-issues has an arrow in front of it, in lists and tables. Click it, or press `→` and `←`, to show and hide them right there. A sub-issue works like every other row: open it, change it, select it, or drag it to another place among its siblings. Without a project of its own, it has the fields of the project of its parent.

The display options have **Expand all sub-issues**, and a choice between sub-issues under their parent, as separate issues, or hidden. When the parent of a sub-issue is not in the same group, for example because another person has it, it is shown there as a pale row with only the sub-issues that belong to the group. Its arrow hides them. Such a row does not count in the group, and selecting all issues leaves it out. When you filter, an open sub-issue that does not match is pale.

### Expand and collapse everything

Two buttons at the top of a list or table work on all of it, one level per click. **Collapse** closes all sub-issues first, and then all groups. **Expand** opens all groups first, and then all sub-issues. The tooltip says what the next click does. This changes only what you see now, not the display options of the list or the view.

### Search in a list

`Ctrl F` searches the list that is open. It looks at everything a row can show: the title, the ID, the status, the priority, the person, the labels, the project, the due date and the fields of the project. With several words, all of them must match: `high alex`. It does not look at descriptions and comments.

Sub-issues are found too, below their parent, which is pale when it does not match itself. The first search in a list loads the sub-issues that nobody opened yet, which can take a few seconds. `Enter` goes to the first result, and `Esc` ends the search.

### Filters

Press `F` and type what you look for: `urgent`, `me`, the name of a label, or a part of a title. Or choose a field first, then its values.

- A condition can have several values, and one of them is enough. Click **is** to turn it into **is not**. With several labels you can also ask for **has all of**.
- Dates and numbers take ranges. Type `10 days`, `last 2 weeks`, `this month` or `jan 5` for a date and `3+` or `3-8` for a number, or choose **Custom range**. In the first menu, put the name of the field in front: `created last week`.
- Click the **and** between two conditions to change it to **or**. The others stay as they are, and brackets appear where they are needed: in "Assignee is Me **or** Creator is Me **or** Status is Done", a click on the second **or** gives "(Assignee is Me **or** Creator is Me) **and** Status is Done".
- **Group of conditions**, at the end of the filter menu, puts conditions in brackets: "Priority is Urgent, **or** (Label is Bug **and** nobody is assigned)". A group always joins its conditions the other way than the rest of the filter.
- "Me" means the person who looks at the list, so a shared view fits everyone.
- A filter by a completed status shows all completed issues, even when the display options hide them.

### Order

The **Ordering** of a list or table sorts the issues in each group, and also the groups of people, projects and labels: with "Last updated", the person whose issue changed last comes first. With "Title", these groups go by their names. Groups with an order of their own, such as sections, priorities and due dates, keep it, unless you order by the same field. The group without a value is always last, and the columns of a board stay where they are.

### Tables

In the table layout, the `+` at the end of the header adds and removes columns. Click the name of a column to sort or group by it, or to hide it. Drag the name to move the column, and drag its edge to change the width. A double click on the edge brings the usual width back. Click a cell to change its value: when the issue is selected, all selected issues change.

### Views

The views of a project are tabs at its top. Click the name of a view to rename it. The `...` button also duplicates and deletes it.

A view is yours alone until you share it. **Share** has three choices: only you, everyone who sees the project (or everyone in your first workspace, for a view that is not of a project), or everyone, and they can change it too.

You can always filter and sort a view for yourself. Your changes stay in your browser, and **Discard** drops them. Nobody else sees them until you press **Save for everyone**. **Save as my copy** keeps them as your own view. The menu of a shared view also copies its link.

Views live only in Vinyasa, the task tracker does not get them.

### Moving issues

Drag an issue to another group to change it. On a board grouped by status, that changes the status.

## Change many issues at once

Select issues with `X`, `Shift J`, `Shift K` or `Ctrl A`. Every shortcut for an issue then changes all of them. A right click shows the same actions as a menu.

## Read an issue

The panel at the right shows the fields that have a value. **Show empty fields** below them brings up the others.

The width button at the top of an issue switches between narrow, wide and full width. A block of code has buttons to copy it and to wrap its long lines. A click on an image shows it in full size: the arrow keys go to the next one, a click zooms in, and `Esc` closes it. Drag the edge of a side panel to resize it, and double-click the edge to reset it. Vinyasa remembers all of this in your browser.

### Tables in a description

Click a cell to edit it, `Tab` goes to the next one. The button at the corner of the cell adds and deletes rows and columns, and merges cells. Drag the line between two columns to change their width. To add a table, select some text and press the table button, or paste one from a spreadsheet.

A description with something that Vinyasa does not know stays read-only, so nothing gets lost.

## Arrange issues

Drag an issue up or down to change its place, in a project or in the sub-issues of an issue. Select several first to move them together: the box next to an issue selects it, and `Shift` with a click selects everything in between. The bar at the bottom and the right-click menu move the selection to the top or the bottom.

A project keeps your order when it is grouped by status and in manual order. The task tracker gets the same order.

## Open something in the task tracker

The arrow button opens an issue or a project in the task tracker. It is always at the right edge: the last button at the top of a page, and at the end of a row when you point at it. `O` does the same for an issue.

## Undo

`Ctrl Z` takes back your last change, also after a delete.

## Projects

The sidebar has the projects that you own or are a member of, and your favorites. The **Projects** page has all the others. Find them by name, team or lead, and star one to keep it in the sidebar.

The settings of a project from a task tracker choose which of its fields hold the status, the priority and the estimate. They apply to everybody. In a workspace of Vinyasa, **New project** creates a project, and its settings change the name, the people, the statuses and who sees it.

Some projects have two things that look like a status: the sections that their issues move through, and a field named Status. There the round icon and the default groups are the **section**, and the **Status** field is a colored label in each row, card and sub-issue. Click it to change it, or press `Shift S`. An issue without a status shows an empty label when you point at its row. With several issues selected, the change applies to all of them that have the field. In lists across projects, the built-in groups are called **Progress**, so that they are not mistaken for that field.

## Inbox

The inbox tells you what happened on your issues. Open a notification to see the issue next to it.

## Pull requests

When your organization has set up a code host such as [GitHub](code-hosts/github.md), pull requests that link to an issue appear on it: as a small label in lists, tables and boards, and at the top of the panel at the right of the issue, together with those of its sub-issues. Open **Reviews** once and connect your own account. You see only the repositories that this account can read.

**Reviews** has two pages. **For you** shows what waits for your review, and your own open pull requests. **All open** shows the rest, by repository.

A pull request has two pages too:

- **Overview** has the description, the discussion and the commits. At the right are the reviewers, the checks, the labels, the assignees and the branches. With the rights for it, you change them there, and also the title and the description. Your own comments have buttons to edit and delete them.
- **Changes** has the files, in one column or side by side. Point at a line and press the `+` to comment on it. **Comment now** sends it alone. **Add to review** keeps it as a draft in your browser until you send the review.

**Review** sends your drafts with a comment, an approval or a request for changes. On your own pull request the button is called **Send comments**, and it appears once you have a draft. The merge button offers the methods that the repository allows. When merging is not possible, it says why: conflicts, an outdated branch, or rules that are not met. The `...` menu turns a pull request into a draft, closes it and opens it again.

The filter and the display options have **Pull request**, for example to find all issues whose pull request is in review.

## Coding agents

An agent such as Claude Code can find, create, change and reorder issues for you. Click the name at the top left and open **Connected agents** to connect one, to see what agents changed, and to disconnect them. [More about it](agents.md)

## Without a connection

You can keep reading and changing issues. Your changes wait on your computer and are sent when you are back. If the task tracker refuses one, Vinyasa takes it back and tells you why.

## Shortcuts

`?` shows them in the app. On a Mac, use `Cmd` in place of `Ctrl`.

| Anywhere | |
| --- | --- |
| `Ctrl K` | Search and commands |
| `C` | New issue |
| `G` then `I` | Inbox |
| `G` then `M` | My issues |
| `G` then `R` | Reviews |
| `G` then `P` | Projects |
| `G` then `A` | All issues |
| `[` | Show or hide the sidebar |
| `Ctrl Z` | Undo |

| In a list | |
| --- | --- |
| `J`, `K` | Move down and up |
| `Enter` | Open the issue |
| `→`, `←` | Show and hide the sub-issues |
| `Shift →`, `Shift ←` | Expand and collapse everything, one level at a time |
| `X` | Select the issue |
| `Shift J`, `Shift K` | Select more |
| `Alt ↑`, `Alt ↓` | Move up or down |
| `Alt Shift ↑`, `Alt Shift ↓` | Move to the top or the bottom |
| `Ctrl A` | Select all |
| `Esc` | Clear the selection, or go back |
| `Ctrl F` | Search in the list |
| `F` | Filter |
| `Shift V` | Display options |
| `Shift F` | Add the project to the favorites |
| `Ctrl Shift B` | Switch between list and board |

| On an issue | |
| --- | --- |
| `S` | Status, or the section in a project with a separate status field |
| `Shift S` | The status field of such a project |
| `P` | Priority |
| `A` | Assignee |
| `I` | Assign to me |
| `L` | Labels |
| `Shift P` | Projects |
| `Shift D` | Due date |
| `Shift E` | Estimate |
| `O` | Open in the task tracker |
| `Delete` | Delete |

| On a pull request | |
| --- | --- |
| `1`, `2` | Overview, changes |
| `J`, `K` | Next and previous file |
| `V` | Mark the file as viewed |
| `Esc` | Go back |
