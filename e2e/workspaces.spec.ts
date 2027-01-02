import type { Page } from '@playwright/test';
import { expect, test } from './stack.ts';

async function createWorkspace(app: Page, name: string, issueKey: string): Promise<void> {
  await app.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Demo workspace' }).click();
  await app.getByRole('option', { name: 'Workspaces' }).click();
  await app.getByLabel('Name of the workspace').fill(name);
  await app.getByLabel('Issue key').fill(issueKey);
  await app.getByRole('button', { name: 'Create workspace' }).click();
  await expect(app.getByText('All workspaces')).toBeVisible();
}

test('a workspace of this server works beside the one of Asana', async ({ app, stack }) => {
  // given
  const main = app.getByRole('navigation', { name: 'Main' });
  await createWorkspace(app, 'Garden', 'gar');

  // when
  await app.getByRole('main').getByRole('button', { name: 'New project' }).click();
  await app.getByLabel('Name of the project').fill('Vegetables');
  await app.getByRole('button', { name: 'Create project' }).click();
  await expect(app.getByRole('heading', { name: 'Vegetables' })).toBeVisible();
  await app.keyboard.press('c');
  const dialog = app.getByRole('dialog', { name: 'New issue' });
  await dialog.getByLabel('Title').fill('Plant the tomatoes');
  await dialog.getByRole('button', { name: 'Create issue' }).click();
  const row = app.getByRole('row').filter({ hasText: 'Plant the tomatoes' });
  await expect(row).toContainText('GAR-1');
  await row.hover();
  await app.keyboard.press('i');

  // then
  await main.getByRole('link', { name: 'My issues' }).click();
  await expect(app.getByRole('row').filter({ hasText: 'GAR-1' })).toBeVisible();
  const ofAsana = [...stack.world.tasks.values()].find(({ name }) => name === 'Plant the tomatoes');
  expect(ofAsana).toBeUndefined();
  await app.reload();
  await expect(app.getByRole('row').filter({ hasText: 'GAR-1' })).toBeVisible();
  await expect(main.getByRole('link', { name: 'Vegetables' })).toBeVisible();
});

test('a colleague joins with the link of an invitation', async ({ app, browser, stack }) => {
  // given
  const colleague = [...stack.world.users.values()][1];
  await createWorkspace(app, 'Garden', 'gar');
  await app.goto(`${stack.url}/workspaces`);
  await app.getByRole('link', { name: 'Settings of Garden' }).click();
  await app.getByLabel('Email address to invite').fill(colleague?.email ?? '');
  await app.getByRole('button', { name: 'Invite', exact: true }).click();
  const link = await app.getByText(`${stack.url}/join#`).innerText();
  const context = await browser.newContext();
  await context.request.post(`${stack.url}/api/connect/asana/token`, {
    headers: { origin: stack.url },
    data: { token: colleague?.token },
  });

  // when
  const page = await context.newPage();
  await page.goto(link);
  await page.getByRole('button', { name: 'Join' }).click();

  // then
  await expect(page.getByText('All workspaces')).toBeVisible();
  await expect(app.getByRole('list', { name: 'People' })).toContainText(colleague?.name ?? '');
  await context.close();
});

test('when the connection to Asana ends, the other workspace goes on, and the person connects again', async ({ app, stack }) => {
  // given
  const [me] = stack.world.users.values();
  const main = app.getByRole('navigation', { name: 'Main' });
  await createWorkspace(app, 'Garden', 'gar');

  // when
  if (me) {
    me.token = 'another-token';
  }
  await main.getByRole('link', { name: 'Web app' }).click();
  await app.getByRole('row').nth(1).locator('[data-title]').click();

  // then
  await expect(main.getByText('Demo workspace is not up to date')).toBeVisible();
  await expect(main.getByText('Web app')).toBeVisible();
  await main.getByText('Demo workspace is not up to date').click();
  await app.getByLabel('Asana personal access token').fill('another-token');
  await app.getByRole('button', { name: 'Connect with a token' }).click();
  await expect(main.getByText('Demo workspace is not up to date')).toBeHidden();
});
