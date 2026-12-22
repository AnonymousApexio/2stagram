import { join } from './members.ts';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';

test('should_serve_a_clean_mp4_when_a_new_member_publishes', async ({
  page,
}) => {
  const username = await join(page);
  await page.getByRole('link', { name: 'Mon profil', exact: true }).click();
  await page.getByRole('link', { name: 'Modifier mon profil' }).click();
  await page.locator('#bio').fill('Voyage en montagne');
  await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await expect(page.getByText('Profil enregistré.')).toBeVisible();
  await page.getByRole('link', { name: 'Membres', exact: true }).click();
  await page.getByLabel('Début du pseudo').fill(username);
  await page.getByRole('button', { name: 'Rechercher' }).click();
  await expect(page.getByText('Aucun membre', { exact: false })).toBeVisible();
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
  const caption = 'Balade #été' + username;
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
  const path = '/api/v1/posts/' + post.id + '/media';
  expect(post.media.url).toBe(path);
  const response = await page.request.get(path);
  expect(response.status()).toBe(200);
  expect(response.headers()['content-type']).toContain('video/mp4');
  const cleaned = await response.body();
  expect(cleaned.includes(title)).toBe(false);
  // Compare the single media data box in this two-frame fixture.
  const start = source.indexOf('mdat');
  expect(start).toBeGreaterThanOrEqual(4);
  const end = start - 4 + source.readUInt32BE(start - 4);
  expect(end).toBeGreaterThan(start + 4);
  expect(cleaned.includes(source.subarray(start, end))).toBe(true);

  const hashtag = '#été' + username;
  await page
    .getByRole('article')
    .filter({ hasText: username })
    .getByRole('link', { name: hashtag, exact: true })
    .click();
  await expect(page.getByRole('heading', { name: hashtag })).toBeVisible();
  await page
    .getByRole('link', { name: 'Voir la publication de ' + username })
    .click();
  await page.getByRole('link', { name: 'Modifier', exact: true }).click();
  await page.locator('#caption').fill('Description mise à jour');
  await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await expect(
    page.getByText('Description mise à jour', { exact: true }).first(),
  ).toBeVisible();
  await page.goto('/publications/' + post.id);
  await page.getByRole('button', { name: 'Supprimer', exact: true }).click();
  await page.getByRole('button', { name: 'Confirmer la suppression' }).click();
  await expect(page.getByRole('heading', { name: 'Accueil' })).toBeVisible();
  expect((await page.request.get(path)).status()).toBe(404);

  await page.getByRole('button', { name: 'Se déconnecter' }).click();
  await expect(page).toHaveURL(/\/connexion$/);
  expect((await page.request.get(path)).status()).toBe(401);
  await page.goto('/profil/' + username);
  await expect(page.getByText('Voyage en montagne')).toBeVisible();
  await expect(
    page.getByRole('link', { name: 'Modifier mon profil' }),
  ).toHaveCount(0);
  const profile = await page.request.get('/api/v1/users/' + username);
  expect(profile.status()).toBe(200);
  const data = await profile.json();
  expect(data).not.toHaveProperty('email');
  expect(data).not.toHaveProperty('phone');
});
