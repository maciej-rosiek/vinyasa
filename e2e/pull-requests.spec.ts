import type { Page } from '@playwright/test';
import type { PullRequestObject } from '@vinyasa/fake-github';
import { expect, test } from './stack.ts';
import type { Stack } from './stack.ts';

const ME = 'alex-rivera';

async function connect(app: Page, { url }: Stack): Promise<void> {
  await app.goto(`${url}/reviews`);
  await app.getByRole('link', { name: 'Connect GitHub' }).click();
  await expect(app.getByRole('heading', { name: /Waiting for your review/ })).toBeVisible();
}

function waitingForMe({ code }: Stack): PullRequestObject {
  const found = [...code.pullRequests.values()].find(
    ({ state, requested, threads }) => state === 'OPEN' && requested.has(ME) && threads[0],
  );
  if (!found) {
    throw new Error('the seed has no pull request that waits for a review');
  }
  return found;
}

test('a pull request is opened from its issue, reviewed and merged', async ({ app, stack }) => {
  // given
  await connect(app, stack);
  const pullRequest = waitingForMe(stack);
  const [, taskId = ''] = /\/0\/0\/(\d+)/.exec(pullRequest.body) ?? [];
  await app.goto(`${stack.url}/issue/${taskId}`);

  // when
  await app.getByRole('region', { name: 'Pull requests' }).getByRole('link', { name: pullRequest.title }).click();
  await app.getByRole('tab', { name: 'Changes' }).click();
  const file = app.getByRole('region', { name: 'src/ui/dialog.tsx' });
  await file.locator('[data-diff-line=added]').first().hover();
  await file.locator('[data-diff-line=added]').first().getByRole('button').click();
  await app.keyboard.type('Is this name clear?');
  await app.getByRole('button', { name: 'Add to review' }).click();
  await app.getByRole('button', { name: 'Review 1' }).click();
  await app.getByRole('radio', { name: 'Approve' }).check();
  await app.getByRole('textbox', { name: 'Review comment' }).fill('Nice');
  await app.getByRole('button', { name: 'Send review' }).click();

  // then
  await expect(file.getByRole('button', { name: 'Reply' }).first()).toBeVisible();
  await expect
    .poll(() => pullRequest.reviews.map(({ login, state, body }) => ({ login, state, body })))
    .toEqual([{ login: ME, state: 'APPROVED', body: 'Nice' }]);
  expect(pullRequest.threads.at(-1)).toMatchObject({ path: 'src/ui/dialog.tsx', comments: [{ login: ME, body: 'Is this name clear?' }] });
  await app.getByRole('button', { name: 'Squash and merge' }).click();
  await expect.poll(() => pullRequest.state).toBe('MERGED');
  await expect(app.getByRole('heading', { level: 1 }).getByTitle('Merged')).toBeVisible();
});

test('the title, the description, the labels and the reviewers of a pull request can be changed', async ({ app, stack }) => {
  // given
  await connect(app, stack);
  const pullRequest = waitingForMe(stack);
  await app.goto(`${stack.url}/review/${pullRequest.repository.name}/${pullRequest.number}`);

  // when
  await app.getByRole('textbox', { name: 'Title' }).fill('A better title');
  await app.keyboard.press('Enter');
  await app.getByRole('button', { name: 'Edit description' }).click();
  await app.getByRole('textbox', { name: 'Description' }).fill('It is **shorter** now');
  await app.getByRole('button', { name: 'Save' }).click();
  await app.getByRole('button', { name: 'Change the labels' }).click();
  await app.getByRole('option').first().click();
  await app.keyboard.press('Escape');
  await app.getByRole('button', { name: 'Change the reviewers' }).click();
  await app.getByRole('option', { name: 'Tom Becker' }).click();

  // then
  await expect(app.getByRole('strong').getByText('shorter')).toBeVisible();
  await expect.poll(() => pullRequest.title).toBe('A better title');
  await expect.poll(() => pullRequest.body).toBe('It is **shorter** now');
  await expect.poll(() => pullRequest.labels.length).toBe(1);
  await expect.poll(() => pullRequest.requested.has('tom-becker')).toBe(true);
});

test('the header stays in place when the tab changes', async ({ app, stack }) => {
  // given
  await connect(app, stack);
  const pullRequest = waitingForMe(stack);
  await app.goto(`${stack.url}/review/${pullRequest.repository.name}/${pullRequest.number}`);
  const parts = [app.getByRole('tab', { name: 'Changes' }), app.getByRole('button', { name: 'Review', exact: true })];
  await expect(app.getByRole('heading', { name: 'Activity' })).toBeVisible();
  const before = await Promise.all(parts.map((part) => part.boundingBox()));

  // when
  await app.getByRole('tab', { name: 'Changes' }).click();
  await expect(app.getByRole('region', { name: 'src/ui/dialog.tsx' })).toBeVisible();

  // then
  expect(await Promise.all(parts.map((part) => part.boundingBox()))).toEqual(before);
});
