import type { Locator } from '@playwright/test';
import type { FieldObject } from '@vinyasa/fake-asana';
import { expect, rowOf, test } from './stack.ts';

test('the keyboard moves an issue, and undo brings it back', async ({ app, stack }) => {
  // given
  const task = stack.taskIn('In Progress');
  await rowOf(app, task).hover();

  // when
  await app.keyboard.press('s');
  await app.keyboard.type('review');
  await app.keyboard.press('Enter');

  // then
  await expect(rowOf(app, task).getByRole('button', { name: 'Status: In Review' })).toBeVisible();
  await expect.poll(() => stack.sectionOf(task)).toBe('In Review');
  await app.keyboard.press('Control+z');
  await expect(rowOf(app, task).getByRole('button', { name: 'Status: In Progress' })).toBeVisible();
  await expect.poll(() => stack.sectionOf(task)).toBe('In Progress');
});

test('a new issue opens at once and arrives in Asana', async ({ app, stack }) => {
  // given
  await app.keyboard.press('c');
  const dialog = app.getByRole('dialog', { name: 'New issue' });

  // when
  await dialog.getByLabel('Title').fill('Teach the map to fold');
  await dialog.getByRole('textbox', { name: 'Description' }).click();
  await app.keyboard.type('It must fit in a pocket');
  await dialog.getByRole('button', { name: 'Create issue' }).click();
  await app.getByRole('button', { name: 'Open issue' }).click();

  // then
  await expect(app.getByRole('textbox', { name: 'Title' })).toHaveValue('Teach the map to fold');
  const created = () => [...stack.world.tasks.values()].find(({ name }) => name === 'Teach the map to fold');
  await expect.poll(created).toMatchObject({ htmlNotes: '<body>It must fit in a pocket</body>', projectIds: [stack.project.gid] });
  await expect(app).toHaveURL(`${stack.url}/issue/${created()?.gid}`);
});

test('a change of a colleague in Asana appears without a reload', async ({ app, stack }) => {
  // given
  const task = stack.taskIn('Todo');
  const [, colleague] = [...stack.world.users.keys()];
  await rowOf(app, task).scrollIntoViewIfNeeded();

  // when
  stack.world.updateTask(colleague ?? '', task.gid, { name: 'Renamed by a colleague' });

  // then
  await expect(rowOf(app, task)).toContainText('Renamed by a colleague');
});

test('a card dragged to another column changes the section in Asana', async ({ app, stack }) => {
  // given
  const task = stack.taskIn('In Progress');
  await app.keyboard.press('Control+Shift+B');
  const card = app.locator(`article[data-task-id="${task.gid}"]`);

  // when
  await card.hover();
  await app.mouse.down();
  await app.getByRole('region', { name: 'Todo' }).hover({ position: { x: 160, y: 200 } });
  await app.mouse.up();

  // then
  await expect(app.getByRole('region', { name: 'Todo' }).locator(`article[data-task-id="${task.gid}"]`)).toBeVisible();
  await expect.poll(() => stack.sectionOf(task)).toBe('Todo');
});

test('a description and a comment with a mention arrive in Asana', async ({ app, stack }) => {
  // given
  const task = stack.taskIn('In Progress');
  stack.world.updateTask(task.createdById, task.gid, { htmlNotes: '<body>First line</body>' });
  await rowOf(app, task).locator('[data-title]').click();
  const description = app.getByRole('textbox', { name: 'Description' });
  await expect(description).toContainText('First line');

  // when
  await description.click();
  await app.keyboard.press('Control+End');
  await app.keyboard.type(' and **more**');
  await app.getByRole('textbox', { name: 'Leave a comment' }).click();
  await app.keyboard.type('Look at this, @priya');
  await app.keyboard.press('Enter');
  await app.keyboard.press('Control+Enter');

  // then
  await expect.poll(() => stack.world.task(task.gid).htmlNotes).toBe('<body>First line and <strong>more</strong></body>');
  const priya = [...stack.world.users.values()].find(({ name }) => name === 'Priya Natarajan');
  const comments = () =>
    [...stack.world.stories.values()]
      .filter(({ taskId, type }) => taskId === task.gid && type === 'comment')
      .map(({ htmlText }) => htmlText);
  await expect.poll(comments).toContainEqual(expect.stringMatching(new RegExp(`Look at this, <a [^>]*data-asana-gid="${priya?.gid}"`)));
});

test('code can be copied and wrapped, in the full width of the issue', async ({ app, stack, context }) => {
  // given
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const task = stack.taskIn('In Progress');
  const command = `deploy ${'--with-a-long-option '.repeat(20)}`.trim();
  stack.world.updateTask(task.createdById, task.gid, { htmlNotes: `<body>Run this<pre># first\n${command}</pre></body>` });
  await rowOf(app, task).locator('[data-title]').click();
  const code = app.getByRole('textbox', { name: 'Description' }).locator('pre');
  await expect(code).toContainText('# first');
  const hiddenWidth = () => code.evaluate(({ scrollWidth, clientWidth }) => scrollWidth - clientWidth);
  const narrowWidth = (await code.boundingBox())?.width ?? 0;
  expect(await hiddenWidth()).toBeGreaterThan(0);

  // when
  await code.hover();
  await app.getByRole('button', { name: 'Copy the code' }).click();
  await app.getByRole('button', { name: 'Wrap long lines' }).click();
  await app.getByRole('button', { name: 'Width: narrow, change to wide' }).click();
  await app.getByRole('button', { name: 'Width: wide, change to full width' }).click();

  // then
  expect(await app.evaluate(() => navigator.clipboard.readText())).toBe(`# first\n${command}`);
  await expect.poll(hiddenWidth).toBe(0);
  expect((await code.boundingBox())?.width).toBeGreaterThan(narrowWidth);
  await app.reload();
  await expect(code).toHaveAttribute('data-wrapped', 'true');
  await expect(app.getByRole('button', { name: 'Width: full width, change to narrow' })).toBeVisible();
});

test('selected sub-issues are dragged together, and undo puts them back', async ({ app, stack }) => {
  // given
  const parent = stack.taskIn('In Progress');
  const children = ['One', 'Two', 'Three', 'Four', 'Five'].map(
    (name) => stack.world.createTask(parent.createdById, { name }, { parentId: parent.gid }).gid,
  );
  const initial = [...stack.world.task(parent.gid).childIds];
  await rowOf(app, parent).locator('[data-title]').click();
  const section = app.getByRole('region', { name: 'Sub-issues' });
  const rows = section.locator('[data-task-id]');
  const shownOrder = () => rows.evaluateAll((all) => all.map((row) => row.getAttribute('data-task-id')));
  await expect.poll(shownOrder).toEqual(initial);
  const [one = '', two = '', three = '', four = '', five = ''] = children;
  const before = initial.slice(0, -children.length);
  const row = (id: string) => section.locator(`[data-task-id="${id}"]`);

  // when
  await row(three).hover();
  await row(three).getByRole('checkbox').click();
  await row(five).hover();
  await row(five)
    .getByRole('checkbox')
    .click({ modifiers: ['Shift'] });
  await row(four).locator('[data-title]').hover();
  await app.mouse.down();
  await row(two).hover({ position: { x: 200, y: 6 } });
  await app.mouse.up();

  // then
  const dragged = [...before, one, three, four, five, two];
  expect(await shownOrder()).toEqual(dragged);
  await expect.poll(() => stack.world.task(parent.gid).childIds).toEqual(dragged);
  await app.keyboard.press('Control+z');
  expect(await shownOrder()).toEqual(initial);
  await expect.poll(() => stack.world.task(parent.gid).childIds).toEqual(initial);
  await app.getByRole('button', { name: 'Move to top' }).click();
  const atTop = [three, four, five, ...before, one, two];
  await expect.poll(() => stack.world.task(parent.gid).childIds).toEqual(atTop);
  await app.reload();
  await expect.poll(shownOrder).toEqual(atTop);
});

test('sub-issues open below their parent in the list', async ({ app, stack }) => {
  // given
  const parent = stack.taskIn('In Progress');
  const child = stack.world.createTask(parent.createdById, { name: 'Pack the bags' }, { parentId: parent.gid });
  await expect(rowOf(app, parent).getByRole('button', { name: 'Show the sub-issues' })).toBeVisible();

  // when
  await rowOf(app, parent).getByRole('button', { name: 'Show the sub-issues' }).click();
  await rowOf(app, child)
    .getByRole('button', { name: /^Status: / })
    .click();
  await app.getByRole('option', { name: 'Done' }).click();

  // then
  await expect.poll(() => stack.world.task(child.gid).completedAt).not.toBeNull();
  await rowOf(app, child).hover();
  await app.keyboard.press('ArrowLeft');
  await app.keyboard.press('ArrowLeft');
  await expect(rowOf(app, child)).toBeHidden();
});

test('the way back from an issue leads to the same place in the list and on the board', async ({ app, stack }) => {
  // given
  const list = app.getByRole('grid', { name: 'Issues' });
  const places = () =>
    app.evaluate(() =>
      [...document.querySelectorAll('[data-task-id]')].map(
        (row) => `${row.getAttribute('data-task-id')} ${row.getBoundingClientRect().top}`,
      ),
    );
  const open = async (item: Locator) => {
    const id = await item.getAttribute('data-task-id');
    await item.click({ position: { x: 300, y: 12 } });
    await expect(app).toHaveURL(`${stack.url}/issue/${id}`);
    await expect(app.getByRole('textbox', { name: 'Title' })).toBeVisible();
  };
  await app.getByRole('button', { name: 'Show the sub-issues' }).first().click();
  await expect(app.getByRole('button', { name: 'Hide the sub-issues' })).toBeVisible();
  await app.getByRole('button', { name: /^In Review/ }).click();
  await list.evaluate((area) => area.scrollTo({ top: 517 }));
  await expect.poll(() => list.evaluate((area) => area.scrollTop)).toBe(517);
  await app.mouse.move(700, 450);
  const before = await places();

  // when
  await open(app.locator('[role=row][data-task-id]:hover'));
  await app.goBack();
  await expect(list).toBeVisible();

  // then
  expect(await list.evaluate((area) => area.scrollTop)).toBe(517);
  await expect.poll(places).toEqual(before);

  // when
  await app.locator('[role=row][data-task-id]:hover').click({ position: { x: 300, y: 12 } });
  await app
    .getByRole('main')
    .getByRole('link', { name: `Back to ${stack.project.name}` })
    .click();

  // then
  await expect.poll(places).toEqual(before);

  // when
  await app.keyboard.press('Control+Shift+B');
  const column = app.getByRole('region', { name: 'Todo' }).locator('[data-drag-scroll]');
  await column.hover();
  await app.mouse.wheel(0, 345);
  await expect.poll(() => column.evaluate((area) => area.scrollTop)).toBe(345);
  const cards = await places();
  await open(app.locator('article[data-task-id]:hover'));
  await app.keyboard.press('Escape');

  // then
  await expect.poll(() => column.evaluate((area) => area.scrollTop)).toBe(345);
  await expect.poll(places).toEqual(cards);
});

test('an issue leads back to the list that it was opened from, also from its sub-issue', async ({ app, stack }) => {
  // given
  await app.getByRole('link', { name: 'My issues' }).click();
  await app.getByRole('tab', { name: 'Created' }).click();
  await app
    .getByRole('row')
    .filter({ has: app.getByRole('button', { name: 'Show the sub-issues' }) })
    .first()
    .locator('[data-title]')
    .click();
  await expect(app.getByRole('link', { name: 'Back to My issues' })).toHaveText('My issues');

  // when
  await app.getByRole('article').locator('[data-task-id] [data-title]').first().click();
  await expect(app.getByRole('textbox', { name: 'Title' })).toBeVisible();
  await app.reload();
  await app.getByRole('link', { name: 'Back to My issues' }).click();

  // then
  await expect(app).toHaveURL(`${stack.url}/my-issues/created`);
});

test('the search of a list finds fields and sub-issues that nobody opened yet, and a reload keeps the list as it was', async ({
  app,
  stack,
}) => {
  // given
  const [parentId = ''] = stack.project.sections
    .flatMap(({ taskIds }) => taskIds)
    .filter((id) => !stack.world.task(id).completed && stack.world.task(id).childIds.length > 1);
  const parent = stack.world.task(parentId);
  const [childId = '', otherId = ''] = parent.childIds;
  stack.world.updateTask(parent.createdById, childId, { name: 'Polish the brass compass' });
  const child = stack.world.task(childId);
  const [colleague] = [...stack.world.users.values()].slice(-1);
  const assigned = stack.taskIn('Todo');
  stack.world.updateTask(parent.createdById, assigned.gid, { name: 'Paint the lighthouse', assigneeId: colleague?.gid ?? null });
  await expect(rowOf(app, assigned)).toContainText('Paint the lighthouse');

  // when
  await app.keyboard.press('Control+f');
  await app.keyboard.type('compass brass');

  // then
  await expect(rowOf(app, child)).toBeVisible();
  await expect(rowOf(app, parent)).toBeVisible();
  await expect(rowOf(app, stack.world.task(otherId))).toBeHidden();
  await app.getByRole('textbox', { name: 'Search this list' }).fill(`lighthouse ${colleague?.name}`);
  await expect(rowOf(app, assigned)).toBeVisible();
  await expect(rowOf(app, child)).toBeHidden();

  // when
  await app.keyboard.press('Escape');
  const list = app.getByRole('grid', { name: 'Issues' });
  await expect(async () => {
    await list.evaluate((area) => area.scrollBy({ top: 237 }));
    await expect(rowOf(app, parent)).toBeVisible({ timeout: 100 });
  }).toPass();
  await rowOf(app, parent).getByRole('button', { name: 'Show the sub-issues' }).click();
  await list.evaluate((area) => area.scrollBy({ top: 137 }));
  await expect(rowOf(app, child)).toBeVisible();
  const before = await rowOf(app, child).boundingBox();
  await app.reload();

  // then
  await expect(rowOf(app, child)).toBeVisible();
  await expect.poll(async () => (await rowOf(app, child).boundingBox())?.y).toBe(before?.y);
});

test('the project picker suggests the project of the parent issue, and finds the others by name', async ({ app, stack }) => {
  // given
  const parent = stack.taskIn('In Progress');
  const child = stack.world.createTask(parent.createdById, { name: 'One step' }, { parentId: parent.gid });
  const mobile = [...stack.world.projects.values()].find(({ name }) => name === 'Mobile');
  await rowOf(app, parent).locator('[data-title]').click();
  await app.getByRole('region', { name: 'Sub-issues' }).locator(`[data-task-id="${child.gid}"] [data-title]`).click();
  await expect(app.getByRole('textbox', { name: 'Title' })).toHaveValue('One step');

  // when
  await app.getByRole('button', { name: 'Add to project' }).click();
  const options = app.getByRole('option');
  await expect(options.first()).toContainText('project of the parent issue');
  await expect(options.first()).toContainText(stack.project.name);
  await app.keyboard.type('mob');
  await expect(options.first()).toContainText('Mobile');
  await app.keyboard.press('Enter');

  // then
  await expect.poll(() => stack.world.task(child.gid).projectIds).toEqual([mobile?.gid]);
});

test('the title of the browser tab names the page', async ({ app, stack }) => {
  // given
  const task = stack.taskIn('In Progress');
  await expect(app).toHaveTitle(`${stack.project.name} · Vinyasa`);

  // when
  await rowOf(app, task).locator('[data-title]').click();

  // then
  await expect(app).toHaveTitle(/^WEB-\d+ .+ · Vinyasa$/);
  await app.getByRole('textbox', { name: 'Title' }).fill('Another title');
  await app.keyboard.press('Enter');
  await expect(app).toHaveTitle(/^WEB-\d+ Another title · Vinyasa$/);
  await app.getByRole('link', { name: 'Inbox' }).click();
  await expect(app).toHaveTitle('Inbox · Vinyasa');
  await app.locator('[data-notification-id]').first().click();
  await expect(app).toHaveTitle(/^\w+-\d+ .+ · Vinyasa$/);
  await app.getByRole('link', { name: 'My issues' }).click();
  await expect(app).toHaveTitle('My issues · Vinyasa');
});

test('an issue opens in Asana from its row, its page and the keyboard', async ({ app, stack, context }) => {
  // given
  const task = stack.taskIn('In Progress');
  const address = `https://app.asana.com/0/0/${task.gid}`;
  await context.route('https://app.asana.com/**', (route) => route.fulfill({ body: 'Asana' }));
  const openedBy = async (act: () => Promise<void>) => {
    const [page] = await Promise.all([context.waitForEvent('page'), act()]);
    await page.waitForURL(address);
    await page.close();
  };
  const row = rowOf(app, task);

  // when
  await row.hover();
  await openedBy(() => row.getByRole('link', { name: 'Open in Asana' }).click());
  await openedBy(() => app.keyboard.press('o'));
  await row.locator('[data-title]').click();
  const header = app.locator('main header');
  await openedBy(() => header.getByRole('link', { name: 'Open in Asana' }).click());

  // then
  await expect(app).toHaveURL(new RegExp(`/issue/${task.gid}$`));
});

test('a table in a description is edited and arrives in Asana with its widths', async ({ app, stack }) => {
  // given
  const task = stack.taskIn('In Progress');
  const cell = (text: string) => `<td data-cell-widths="150">${text}</td>`;
  const htmlNotes = `<body>Costs<table><tr>${cell('Item')}${cell('Price')}</tr><tr>${cell('Map')}${cell('10')}</tr></table></body>`;
  stack.world.updateTask(task.createdById, task.gid, { htmlNotes });
  await rowOf(app, task).locator('[data-title]').click();
  const description = app.getByRole('textbox', { name: 'Description' });

  // when
  await description.getByRole('cell', { name: '10' }).click();
  await app.keyboard.press('End');
  await app.keyboard.type('0');
  await app.getByRole('button', { name: 'Change the table' }).click();
  await app.getByRole('option', { name: 'Insert row below' }).click();
  await app.keyboard.press('ArrowDown');
  await app.keyboard.type('20');

  // then
  await expect
    .poll(() => stack.world.task(task.gid).htmlNotes)
    .toBe(
      `<body>Costs<table><tr>${cell('Item')}${cell('Price')}</tr><tr>${cell('Map')}${cell('100')}</tr><tr>${cell('')}${cell('20')}</tr></table></body>`,
    );
});

test('images open in a viewer, from the attachments and from the text', async ({ app, stack }) => {
  // given
  const task = stack.taskIn('In Progress');
  const picture = new Uint8Array(await app.screenshot());
  const [, second] = ['first.png', 'second.png'].map((name) =>
    stack.world.addAttachment(task.createdById, task.gid, { name, type: 'image/png', content: picture }),
  );
  stack.world.updateTask(task.createdById, task.gid, { htmlNotes: `<body>Look<img data-asana-gid="${second?.gid}"/></body>` });
  await rowOf(app, task).locator('[data-title]').click();
  const viewer = app.getByRole('dialog', { name: 'Image viewer' });
  const shown = (name: string) => viewer.getByRole('img', { name });

  // when
  await app.getByRole('link', { name: 'first.png' }).click();

  // then
  await expect.poll(() => shown('first.png').evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
  const fitted = (await shown('first.png').boundingBox())?.width ?? 0;
  await shown('first.png').click();
  await expect.poll(async () => (await shown('first.png').boundingBox())?.width).toBeCloseTo(fitted * 2, 0);
  await app.keyboard.press('ArrowRight');
  await expect(shown('second.png')).toBeVisible();
  await app.keyboard.press('Escape');
  await expect(viewer).toBeHidden();
  await app.getByRole('textbox', { name: 'Description' }).locator(`img[data-image-id="${second?.gid}"]`).click();
  await expect(shown('second.png')).toBeVisible();
  await app.keyboard.press('Escape');
  await expect(app.getByRole('textbox', { name: 'Title' })).toHaveValue(task.name);
});

test('empty fields stay out of the way until a person asks for them', async ({ app, stack }) => {
  // given
  const task = stack.taskIn('In Progress');
  const platform = [...stack.world.fields.values()].find(({ name }) => name === 'Platform');
  const [option] = platform?.options ?? [];
  const valueOf = () => stack.world.task(task.gid).fieldValues[platform?.gid ?? ''];
  stack.world.updateTask(task.createdById, task.gid, { fieldValues: { [platform?.gid ?? '']: [] } });
  await rowOf(app, task).locator('[data-title]').click();
  const field = app.getByRole('button', { name: 'Platform' });
  const showEmpty = app.getByRole('button', { name: 'Show 1 empty field' });
  await expect(showEmpty).toBeVisible();
  await expect(field).toBeHidden();

  // when
  await showEmpty.click();
  await field.click();
  await app.getByRole('option', { name: option?.name ?? '' }).click();

  // then
  await expect.poll(valueOf).toEqual([option?.gid]);
  await expect(showEmpty).toBeHidden();
  await app.reload();
  await expect(field).toContainText(option?.name ?? '');
});

test('changes made offline stay visible and arrive when the connection is back', async ({ app, stack, context }) => {
  // given
  const task = stack.taskIn('In Progress');
  await context.setOffline(true);
  await rowOf(app, task).hover();

  // when
  await app.keyboard.press('p');
  await app.keyboard.type('low');
  await app.keyboard.press('Enter');

  // then
  await expect(rowOf(app, task).getByRole('button', { name: 'Priority: Low' })).toBeVisible();
  await context.setOffline(false);
  const lowOption = [...stack.world.fields.values()].find(({ name }) => name === 'Priority')?.options.find(({ name }) => name === 'Low');
  await expect.poll(() => Object.values(stack.world.task(task.gid).fieldValues)).toContain(lowOption?.gid);
});

test('a filter can be saved as a view', async ({ app }) => {
  // given
  await app.keyboard.press('f');
  await app.keyboard.type('label');
  await app.keyboard.press('Enter');
  await app.keyboard.type('bug');
  await app.keyboard.press('Enter');
  await app.keyboard.press('Escape');

  // when
  await app.getByRole('button', { name: 'Save as view' }).click();
  await app.getByRole('textbox', { name: 'Name of the view' }).fill('Bugs of the web app');
  await app.keyboard.press('Enter');

  // then
  await app.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Bugs of the web app' }).click();
  await expect(app.getByRole('heading', { name: 'Bugs of the web app' })).toBeVisible();
  await expect(app.getByRole('row').first()).toContainText('Bug');
});

test('a view with a group of conditions, sub-groups and a second order keeps its changes until they are saved', async ({ app, stack }) => {
  // given
  const issues = () => app.locator('[role=row][data-task-id]');
  const task = stack.taskIn('Backlog');
  stack.world.updateTask(task.createdById, task.gid, { name: 'Rename the harbour' });
  await app.keyboard.press('f');
  await app.keyboard.type('harbour');
  await app.getByRole('option', { name: 'Title contains "harbour"' }).click();
  await expect(issues()).toHaveCount(1);

  // when
  await app.getByRole('button', { name: 'Add a filter' }).click();
  await app.getByRole('option', { name: 'Group of conditions' }).click();
  await app.keyboard.type('urgent');
  await app.keyboard.press('Enter');
  await app.getByRole('button', { name: 'Add to the group' }).click();
  await app.keyboard.type('bug');
  await app.keyboard.press('Enter');
  await app.getByRole('button', { name: 'Joined with and, change to or' }).first().click();
  await app.keyboard.press('Shift+V');
  await app.getByRole('button', { name: 'Sub-grouping: No sub-grouping' }).click();
  await app.getByRole('option', { name: 'Priority' }).click();
  await app.getByRole('button', { name: 'Ordering: Manual' }).click();
  await app.getByRole('option', { name: 'Due date' }).click();
  await app.getByRole('button', { name: 'Then by: Nothing else' }).click();
  await app.getByRole('option', { name: 'Title' }).click();
  await app.keyboard.press('Escape');
  await app.getByRole('button', { name: 'Save as view' }).click();
  await app.getByRole('textbox', { name: 'Name of the view' }).fill('Harbour');
  await app.getByRole('button', { name: 'Save', exact: true }).click();
  await app.getByRole('button', { name: 'Remove the filter Title' }).click();
  await issues().first().click();
  await app.getByRole('textbox', { name: 'Title' }).waitFor();
  await app.goBack();

  // then
  const filters = app.getByRole('group', { name: 'Filters' });
  await expect(filters.getByRole('button', { name: /^Label: / })).toBeVisible();
  await expect(filters.getByRole('button', { name: /^Title: / })).toBeHidden();
  await app.getByRole('button', { name: 'Discard' }).click();
  await expect(filters.getByRole('button', { name: 'Title: "harbour"' })).toBeVisible();
  await expect(app.getByText('Rename the harbour')).toBeVisible();
  await app.getByRole('button', { name: 'More for this view' }).click();
  await app.getByRole('option', { name: 'Rename' }).click();
  await app.keyboard.type('Port');
  await app.keyboard.press('Enter');
  await expect(app.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Port' })).toBeVisible();
});

test('a table with a field as a column is sorted, edited, saved as a view and shared', async ({ app, stack }) => {
  // given
  const task = stack.taskIn('In Progress');
  const platform = [...stack.world.fields.values()].find(({ name }) => name === 'Platform');
  const [first, second] = platform?.options ?? [];
  const other = [...stack.world.tasks.values()].find(
    ({ gid }) => gid === stack.project.sections.find(({ name }) => name === 'Todo')?.taskIds[0],
  );
  stack.world.updateTask(task.createdById, task.gid, { fieldValues: { [platform?.gid ?? '']: [second?.gid ?? ''] } });
  stack.world.updateTask(task.createdById, other?.gid ?? '', { fieldValues: { [platform?.gid ?? '']: [first?.gid ?? ''] } });
  const cellOf = (gid: string) => app.locator(`[role=row][data-task-id="${gid}"]`).getByRole('button', { name: 'Platform' });

  // when
  await app.getByRole('button', { name: 'Display options' }).click();
  await app.getByRole('button', { name: 'Table' }).click();
  await app.getByRole('button', { name: 'Grouping: Status', exact: true }).click();
  await app.getByRole('option', { name: 'No grouping' }).click();
  await app.keyboard.press('Escape');
  await app.getByRole('button', { name: 'Add or remove columns' }).click();
  await app.getByRole('option', { name: 'Platform' }).click();
  await app.keyboard.press('Escape');
  await expect(cellOf(task.gid)).toContainText(second?.name ?? '');
  await app.getByRole('button', { name: 'Column Platform' }).click();
  await app.getByRole('option', { name: 'First option first' }).click();
  await expect(app.locator('[role=row][data-task-id]').first()).toHaveAttribute('data-task-id', other?.gid ?? '');
  await cellOf(task.gid).click();
  await app.getByRole('option', { name: first?.name ?? '' }).click();
  await app.getByRole('button', { name: 'Save as view' }).click();
  await app.getByRole('textbox', { name: 'Name of the view' }).fill('By platform');
  await app.keyboard.press('Enter');
  await app.getByRole('button', { name: 'Share view' }).click();
  await app.getByRole('option', { name: 'Only I can change it' }).click();

  // then
  await expect.poll(() => stack.world.task(task.gid).fieldValues[platform?.gid ?? '']).toContain(first?.gid);
  await expect(app.getByRole('button', { name: 'Share view' })).toHaveText('Shared');
  await app.reload();
  await expect(app.getByRole('navigation', { name: 'Views of the project' }).getByRole('link', { name: 'By platform' })).toBeVisible();
  await expect(cellOf(task.gid)).toContainText(first?.name ?? '');
  await app.getByRole('button', { name: 'Column Platform' }).click();
  await app.getByRole('option', { name: 'Hide column' }).click();
  await expect(app.getByRole('button', { name: 'Save for everyone' })).toBeVisible();
});

test('a field with several values changes on the selected issues and keeps what each of them had', async ({ app, stack }) => {
  // given
  const platform = [...stack.world.fields.values()].find(({ name }) => name === 'Platform');
  const fieldId = platform?.gid ?? '';
  const [first, second, third] = platform?.options ?? [];
  const [oneId = '', otherId = ''] = stack.project.sections.find(({ name }) => name === 'In Progress')?.taskIds ?? [];
  const one = stack.world.task(oneId);
  const other = stack.world.task(otherId);
  stack.world.updateTask(one.createdById, oneId, { fieldValues: { [fieldId]: [first?.gid ?? ''] } });
  stack.world.updateTask(one.createdById, otherId, { fieldValues: { [fieldId]: [second?.gid ?? ''] } });
  const cellOf = (gid: string) => app.locator(`[role=row][data-task-id="${gid}"]`).getByRole('button', { name: 'Platform' });
  const valuesOf = (gid: string) => stack.world.task(gid).fieldValues[fieldId];
  await app.getByRole('button', { name: 'Display options' }).click();
  await app.getByRole('button', { name: 'Table' }).click();
  await app.keyboard.press('Escape');
  await app.getByRole('button', { name: 'Add or remove columns' }).click();
  await app.getByRole('option', { name: 'Platform' }).click();
  await app.keyboard.press('Escape');
  await expect(cellOf(otherId)).toContainText(second?.name ?? '');

  // when
  for (const task of [one, other]) {
    await rowOf(app, task).hover();
    await app.keyboard.press('x');
  }
  await cellOf(oneId).click();
  await app.getByRole('option', { name: third?.name ?? '' }).click();
  await app.keyboard.press('Escape');

  // then
  await expect.poll(() => valuesOf(oneId)).toEqual([first?.gid, third?.gid]);
  await expect.poll(() => valuesOf(otherId)).toEqual([second?.gid, third?.gid]);
  await app.keyboard.press('Control+z');
  await expect.poll(() => valuesOf(oneId)).toEqual([first?.gid]);
  await expect.poll(() => valuesOf(otherId)).toEqual([second?.gid]);
});

test('a notification opens its issue', async ({ app, stack }) => {
  // given
  const [me] = stack.world.users.keys();
  const taskId = stack.world.notifications.find(({ userId }) => userId === me)?.taskId ?? '';
  const { name } = stack.world.task(taskId);
  await app.getByRole('link', { name: 'Inbox' }).click();

  // when
  await app.getByRole('button', { name }).first().click();

  // then
  await expect(app.getByRole('textbox', { name: 'Title' })).toHaveValue(name);
});

test('the side panels keep the width that a person gives them', async ({ app }) => {
  // given
  const handles = [
    { name: 'Resize the sidebar', by: 60 },
    { name: 'Resize the list of notifications', by: 80 },
    { name: 'Resize the properties', by: -50 },
  ];
  await app.getByRole('link', { name: 'Inbox' }).click();
  await app.locator('[data-notification-id]').first().click();
  const widthOf = async (name: string) => Number(await app.getByRole('separator', { name }).getAttribute('aria-valuenow'));
  const initial = new Map<string, number>();

  // when
  for (const { name, by } of handles) {
    const box = await app.getByRole('separator', { name }).boundingBox();
    const x = (box?.x ?? 0) + 4;
    initial.set(name, await widthOf(name));
    await app.mouse.move(x, 300);
    await app.mouse.down();
    await app.mouse.move(x + by, 320, { steps: 5 });
    await app.mouse.up();
  }
  await app.reload();

  // then
  for (const { name, by } of handles) {
    await expect(app.getByRole('separator', { name })).toHaveAttribute('aria-valuenow', String((initial.get(name) ?? 0) + Math.abs(by)));
  }
  await app.getByRole('separator', { name: 'Resize the sidebar' }).dblclick();
  expect(await widthOf('Resize the sidebar')).toBe(initial.get('Resize the sidebar'));
});

test('a project found in the browser can be kept in the sidebar', async ({ app, stack }) => {
  // given
  const sidebar = app.getByRole('navigation', { name: 'Main' });
  const [me = ''] = stack.world.users.keys();
  const foreign = [...stack.world.projects.values()].find(({ ownerId, memberIds }) => ownerId !== me && !memberIds.includes(me));
  const name = foreign?.name ?? '';
  await expect(sidebar.getByRole('link', { name })).toBeHidden();
  await sidebar.getByRole('link', { name: 'Projects' }).click();

  // when
  await app.getByRole('textbox', { name: 'Search projects' }).fill(name);
  await app.keyboard.press('Enter');
  await app.getByRole('button', { name: 'Add to favorites' }).click();

  // then
  await expect(sidebar.getByRole('region', { name: 'Favorites' }).getByRole('link', { name })).toBeVisible();
  await app.reload();
  await expect(sidebar.getByRole('region', { name: 'Favorites' }).getByRole('link', { name })).toBeVisible();
});

test.describe('with a slow Asana', () => {
  test.use({ asanaLatencyMs: 800 });

  test('the screen does not wait for Asana', async ({ app, stack }) => {
    // given
    const task = stack.taskIn('In Progress');
    await rowOf(app, task).hover();
    await app.keyboard.press('s');
    const option = app.getByRole('option', { name: 'In Review' });
    await option.waitFor();

    // when
    const painted = await option.evaluate((element, taskId) => {
      const start = performance.now();
      const status = `[data-task-id="${taskId}"] [aria-label="Status: In Review"]`;
      return new Promise<number>((resolve) => {
        const check = () => (document.querySelector(status) ? resolve(performance.now() - start) : requestAnimationFrame(check));
        element.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        check();
      });
    }, task.gid);

    // then
    expect(painted).toBeLessThan(150);
    expect(stack.sectionOf(task)).toBe('In Progress');
    await expect.poll(() => stack.sectionOf(task)).toBe('In Review');
  });
});

test('a sub-issue without a project has the fields of the project of its parent', async ({ app, stack }) => {
  // given
  const parent = stack.taskIn('Todo');
  const fieldNamed = (name: string) =>
    [...stack.world.fields.values()].find((field) => field.name === name && stack.project.fieldIds.includes(field.gid));
  const [priority, platform] = [fieldNamed('Priority'), fieldNamed('Platform')];
  const optionOf = (field: typeof priority, name: string) => field?.options.find((option) => option.name === name)?.gid ?? '';
  const [firstPlatform] = platform?.options ?? [];
  const child = stack.world.createTask(
    parent.createdById,
    {
      name: 'Check the inherited fields',
      fieldValues: { [priority?.gid ?? '']: optionOf(priority, 'High'), [platform?.gid ?? '']: [firstPlatform?.gid ?? ''] },
    },
    { parentId: parent.gid },
  );

  // when
  await app.goto(`${stack.url}/issue/${child.gid}`);
  const properties = app.getByRole('complementary', { name: 'Properties' });
  await expect(properties.getByRole('button', { name: `Platform: ${firstPlatform?.name}` })).toBeVisible();
  await expect(properties.getByText('from the parent')).toBeVisible();
  await expect(properties.getByRole('button', { name: 'Priority' })).toHaveText('High');
  await properties.getByRole('button', { name: 'Priority' }).click();
  await app.keyboard.type('urgent');
  await app.keyboard.press('Enter');

  // then
  await expect.poll(() => stack.world.tasks.get(child.gid)?.fieldValues[priority?.gid ?? '']).toBe(optionOf(priority, 'Urgent'));
});

test('a status field next to a workflow of sections is shown and changed in the list', async ({ page, stack }) => {
  // given
  const status: FieldObject = {
    gid: stack.world.newId(),
    name: 'Status',
    type: 'enum',
    options: [
      { gid: stack.world.newId(), name: 'In development', color: 'orange' },
      { gid: stack.world.newId(), name: 'Waiting for QA', color: 'purple' },
    ],
  };
  const [development, waiting] = status.options;
  stack.world.fields.set(status.gid, status);
  stack.project.fieldIds.push(status.gid);
  const parent = stack.taskIn('In Progress');
  const inDevelopment = { [status.gid]: development?.gid ?? '' };
  Object.assign(parent.fieldValues, inDevelopment);
  const child = stack.world.createTask(
    parent.createdById,
    { name: 'Check the status of a sub-issue', fieldValues: inDevelopment },
    { parentId: parent.gid },
  );
  await page.goto(stack.url);
  await page.getByRole('button', { name: 'Open the demo workspace' }).click();
  await page.getByRole('navigation', { name: 'Main' }).getByText(stack.project.name).click();
  const row = rowOf(page, parent);
  await expect(row.getByRole('button', { name: 'Section: In Progress' })).toBeVisible();

  // when
  await row.getByRole('button', { name: 'Status: In development' }).click();
  await page.keyboard.type('waiting');
  await page.keyboard.press('Enter');
  await expect(row.getByRole('button', { name: 'Status: Waiting for QA' })).toBeVisible();
  await row.getByRole('button', { name: 'Show the sub-issues' }).click();
  await rowOf(page, child).getByRole('button', { name: 'Status: In development' }).hover();
  await page.keyboard.press('Shift+S');
  await page.keyboard.type('empty');
  await page.keyboard.press('Enter');

  // then
  await expect.poll(() => parent.fieldValues[status.gid]).toBe(waiting?.gid);
  await expect.poll(() => child.fieldValues[status.gid] ?? null).toBeNull();
  expect(stack.sectionOf(parent)).toBe('In Progress');
  await expect(rowOf(page, child).getByRole('button', { name: 'Status: none' })).toBeVisible();
  await row.click();
  const properties = page.getByRole('complementary', { name: 'Properties' });
  await expect(properties.getByRole('button', { name: 'Status: Waiting for QA' })).toBeVisible();
  await expect(properties.getByRole('button', { name: 'Section' })).toHaveText('In ProgressSection');
});

test('sub-issues in another group than their parent are shown below it', async ({ app, stack }) => {
  // given
  const parent = stack.taskIn('In Progress');
  const todo = stack.project.sections.find(({ name }) => name === 'Todo');
  const createChild = (name: string) =>
    stack.world.createTask(parent.createdById, { name }, { parentId: parent.gid, projectId: stack.project.gid, sectionId: todo?.gid });

  // when
  const [first, second] = [createChild('Pack the bags'), createChild('Water the plants')];

  // then
  const pale = rowOf(app, parent).and(app.locator('[data-group-id^="tree/context"]'));
  await expect(rowOf(app, second)).toBeVisible();
  await expect(pale).toHaveCount(1);
  await expect(rowOf(app, parent)).toHaveCount(2);
  await pale.hover();
  await app.keyboard.press('ArrowDown');
  await expect(app.locator('[role=row][data-highlighted]')).toHaveAttribute('data-task-id', new RegExp(`${first.gid}|${second.gid}`));
  await pale.getByRole('button', { name: 'Hide the sub-issues' }).click();
  await expect(rowOf(app, first)).toBeHidden();
  await expect(rowOf(app, second)).toBeHidden();
});

test('two buttons collapse and expand the whole list, level by level', async ({ app, stack }) => {
  // given
  const parent = stack.taskIn('In Progress');
  const child = stack.world.createTask(parent.createdById, { name: 'Pack the bags' }, { parentId: parent.gid });
  await expect(rowOf(app, parent).getByRole('button', { name: 'Show the sub-issues' })).toBeVisible();

  // when
  await app.getByRole('button', { name: 'Expand all sub-issues' }).click();

  // then
  await expect(rowOf(app, child)).toBeVisible();
  await expect(app.getByRole('button', { name: 'Expand all groups' })).toBeDisabled();
  await app.getByRole('button', { name: 'Collapse all sub-issues' }).click();
  await expect(rowOf(app, child)).toBeHidden();
  await app.getByRole('button', { name: 'Collapse all groups' }).click();
  await expect(app.getByRole('row')).toHaveCount(0);
  await app.reload();
  await app.getByRole('button', { name: 'Expand all groups' }).click();
  await rowOf(app, parent).getByRole('button', { name: 'Show the sub-issues' }).click();
  await expect(rowOf(app, child)).toBeVisible();
  await app.keyboard.press('Shift+ArrowLeft');
  await expect(rowOf(app, child)).toBeHidden();
});
