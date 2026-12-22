import { join } from './members.ts';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';

import type { Page } from '@playwright/test';
async function publish(page: Page, username: string) {
  const source = await readFile(
    new URL('../fixtures/metadata.mp4', import.meta.url),
  );
  const title = '2stagram-mp4-test';
  expect(source.includes(title)).toBe(true);
  await page.getByRole('link', { name: 'Publier', exact: true }).click();
  await page.getByLabel('Média', { exact: true }).setInputFiles({
    name: 'metadata.mp4',
    mimeType: 'video/mp4',
    buffer: source,
  });
  // Keep this upload distinct from the same member's publication journey.
  const caption = 'Balade #étéamis' + username;
  await page.locator('#caption').fill(caption);
  const sent = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' &&
      response.url().endsWith('/api/v1/posts'),
  );
  await page.getByRole('button', { name: 'Publier', exact: true }).click();
  const created = await sent;
  expect(created.status()).toBe(201);
  const post = await created.json();

  await expect(page.getByText('Bonjour ' + username + '.')).toBeVisible();
  return Number(post.id);
}
async function visibility(page: Page, post: number, visible: boolean) {
  const base = '/api/v1/posts';
  const response = await page.request.get(base);
  expect(response.status()).toBe(200);
  const ids = (await response.json()).items.map(
    (item: { id: number }) => item.id,
  );
  expect(ids.includes(post)).toBe(visible);
  for (const suffix of ['', '/media', '/reaction']) {
    const result = await page.request.get(base + '/' + post + suffix);
    expect(result.status()).toBe(visible ? 200 : 404);
  }
}
test('should_revoke_both_media_urls_when_a_friend_blocks', async ({
  page,
  browser,
  baseURL,
}) => {
  const other = await browser.newPage({ baseURL });
  try {
    const [a, b] = await Promise.all([join(page), join(other, true)]);
    await page.getByRole('link', { name: 'Membres', exact: true }).click();
    await page.getByLabel('Début du pseudo').fill(b);
    await page.getByRole('button', { name: 'Rechercher' }).click();
    await page.getByRole('button', { name: 'Ajouter en ami' }).click();
    await expect(
      page.getByRole('button', { name: 'Annuler la demande' }),
    ).toBeVisible();
    await other.getByRole('link', { name: /Notifications/ }).click();
    const invitation = other.getByRole('button', {
      name: new RegExp(a + ' vous a envoyé une demande'),
    });
    await expect(invitation).toBeVisible();
    const counter = '/api/v1/notifications/unread-count';
    const before = await (await other.request.get(counter)).json();
    expect(before.unreadCount).toBeGreaterThan(0);
    await invitation.click();
    await expect(other).toHaveURL(/\/amis$/);
    const after = await (await other.request.get(counter)).json();
    expect(after.unreadCount).toBe(before.unreadCount - 1);
    await other.getByRole('button', { name: 'Accepter' }).click();
    await expect(
      other.getByRole('button', { name: 'Retirer', exact: true }),
    ).toBeVisible();
    const [first, second] = await Promise.all([
      publish(page, a),
      publish(other, b),
    ]);
    await visibility(page, second, true);
    await visibility(other, first, true);
    await other.goto('/publications/' + first);
    const vote = other.getByRole('button', {
      name: /^J’aime cette publication/,
    });
    await vote.click();
    await expect(vote).toHaveAttribute('aria-pressed', 'true');
    const reaction = '/api/v1/posts/' + first + '/reaction';
    expect(await (await page.request.get(reaction)).json()).toEqual({
      likeCount: 1,
      dislikeCount: 0,
      myReaction: null,
    });
    await other.reload();
    await expect(vote).toHaveAttribute('aria-pressed', 'true');
    await vote.click();
    await expect(vote).toHaveAttribute('aria-pressed', 'false');
    expect(await (await other.request.get(reaction)).json()).toEqual({
      likeCount: 0,
      dislikeCount: 0,
      myReaction: null,
    });
    const frame = await test.step('Repartager le MP4 public', async () => {
      await other
        .getByRole('button', { name: 'Repartager', exact: true })
        .click();
      const sent = other.waitForResponse(
        (response) =>
          response.url().endsWith('/posts/' + first + '/reshares') &&
          response.request().method() === 'POST',
      );
      await other
        .getByRole('button', { name: 'Confirmer le repartage' })
        .click();
      const created = await sent;
      expect(created.status()).toBe(201);
      await other.getByRole('link', { name: 'Voir mon repartage' }).click();
      await expect(other.locator('article video')).toBeVisible();
      return '/api/v1/posts/' + Number((await created.json()).postId);
    });
    await page.getByRole('link', { name: 'Amis', exact: true }).click();
    await page.getByRole('button', { name: 'Bloquer', exact: true }).click();
    await page.getByRole('button', { name: 'Confirmer' }).click();
    const unblock = page.getByRole('button', {
      name: 'Débloquer',
      exact: true,
    });
    await expect(unblock).toBeVisible();
    await visibility(page, second, false);
    await visibility(other, first, false);
    await test.step('should_preserve_frame_when_root_disappears', async () => {
      expect((await page.request.get(frame)).status()).toBe(404);
      const visible = await other.request.get(frame);
      expect(visible.status()).toBe(200);
      expect((await visible.json()).post).toMatchObject({
        root: null,
        source: null,
        media: null,
      });
      await other.reload();
      await expect(
        other.getByText('Publication indisponible', { exact: true }),
      ).toBeVisible();
      await expect(other.locator('article video')).toHaveCount(0);
      await expect(other.getByText('Balade #étéamis' + a)).toHaveCount(0);
    });
    for (const [client, name] of [
      [page, b],
      [other, a],
    ] as const) {
      expect((await client.request.get('/api/v1/users/' + name)).status()).toBe(
        404,
      );
    }
    await unblock.click();
    await expect(unblock).toHaveCount(0);
    for (const client of [page, other]) {
      const friends = await client.request.get('/api/v1/friends');
      expect((await friends.json()).items).toEqual([]);
    }
  } finally {
    await other.close();
  }
});
