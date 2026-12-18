import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';

test('should_serve_a_clean_mp4_when_a_new_member_publishes', async ({
  page,
}) => {
  const username = 'test' + randomUUID().replaceAll('-', '').slice(0, 12);
  const password = randomUUID();
  await page.goto('/inscription');
  await page.getByLabel('Pseudo', { exact: true }).fill(username);
  await page.getByLabel('Adresse e-mail').fill(username + '@example.test');
  await page.getByLabel('Mot de passe').fill(password);
  await page.getByRole('button', { name: 'S’inscrire' }).click();
  await expect(
    page.getByText('Compte créé. Vous pouvez vous connecter.'),
  ).toBeVisible();

  await page.getByLabel('Pseudo, e-mail ou téléphone').fill(username);
  await page.getByLabel('Mot de passe').fill(password);
  await page.getByRole('button', { name: 'Se connecter' }).click();
  await expect(page.getByText('Bonjour ' + username + '.')).toBeVisible();

  // Share the browser session with the publication API until the editor ships.
  const source = await readFile(
    new URL('../fixtures/metadata.mp4', import.meta.url),
  );
  const title = '2stagram-mp4-test';
  expect(source.includes(title)).toBe(true);
  const created = await page.request.post('/api/v1/posts', {
    headers: {
      Origin: new URL(page.url()).origin,
      'X-CSRF-Protection': '1',
      'Idempotency-Key': randomUUID(),
    },
    multipart: {
      file: { name: 'metadata.mp4', mimeType: 'video/mp4', buffer: source },
    },
  });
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

  await page.getByRole('button', { name: 'Se déconnecter' }).click();
  await expect(page).toHaveURL(/\/connexion$/);
  expect((await page.request.get(path)).status()).toBe(401);
});
