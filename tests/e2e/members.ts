import { expect, test, type Page } from '@playwright/test';

/**
 * Registers a fixture through the UI on first use, then logs in in a fresh context.
 * @param page - Isolated page for this participant.
 * @param peer - Selects the second member of a friendship.
 * @returns The member's username for search and ownership assertions.
 * @throws If the run fixtures are absent or the registration or login fails.
 */
export async function join(page: Page, peer = false) {
  const role = peer ? 'peer' : test.info().project.name;
  const username = process.env['E2E_USER_' + role];
  const password = process.env['E2E_PASS_' + role];
  if (!username || !password) throw new Error('Missing E2E member fixture.');
  const profile = await page.request.get('/api/v1/users/' + username);
  if (profile.status() === 404) {
    await page.goto('/inscription');
    await page.getByLabel('Pseudo', { exact: true }).fill(username);
    await page.getByLabel('Adresse e-mail').fill(username + '@example.test');
    await page.getByLabel('Mot de passe').fill(password);
    await page.getByRole('button', { name: 'S’inscrire' }).click();
    await expect(
      page.getByText('Compte créé. Vous pouvez vous connecter.'),
    ).toBeVisible();
  } else {
    expect(profile.status()).toBe(200);
    expect((await profile.json()).username).toBe(username);
    await page.goto('/connexion');
  }
  await page.getByLabel('Pseudo, e-mail ou téléphone').fill(username);
  await page.getByLabel('Mot de passe').fill(password);
  await page.getByRole('button', { name: 'Se connecter' }).click();
  await expect(page.getByText('Bonjour ' + username + '.')).toBeVisible();

  return username;
}
