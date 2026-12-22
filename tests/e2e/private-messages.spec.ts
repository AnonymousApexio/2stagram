import { expect, test } from '@playwright/test';

test('should_clear_private_view_when_account_changes', async ({ page }) => {
  let viewer: number | null = 1;
  await page.route('**/api/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/auth/logout')) {
      viewer = null;
      return route.fulfill({ status: 204 });
    }
    if (!viewer) return route.fulfill({ status: 401, json: {} });
    if (path.endsWith('/auth/me'))
      return route.fulfill({
        json: {
          id: viewer,
          username: 'Member' + viewer,
          email: 'test@example.test',
          role: 'user',
        },
      });
    if (path.endsWith('/notifications/unread-count'))
      return route.fulfill({ json: { unreadCount: 0 } });
    if (path.endsWith('/conversations'))
      return route.fulfill({
        json: {
          items:
            viewer === 3
              ? []
              : [
                  {
                    conversationId: 1,
                    username: viewer === 1 ? 'Bob' : 'Alice',
                    unreadCount: 1,
                  },
                ],
          nextCursor: null,
        },
      });
    if (viewer !== 3 && path.endsWith('/1/messages'))
      return route.fulfill({
        json: {
          items: [
            {
              messageId: 1,
              sentAt: '2026-12-19T13:00:00.000Z',
              body: 'Texte privé',
              mine: viewer === 2,
              unavailable: false,
            },
          ],
          nextCursor: null,
        },
      });
    return route.fulfill({ status: 404, json: {} });
  });
  for (const id of [1, 2]) {
    viewer = id;
    await page.goto('/messages');
    await page
      .getByRole('button', { name: id === 1 ? /Bob/ : /Alice/ })
      .click();
    await expect(page.getByText('Texte privé')).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    await page.getByRole('button', { name: 'Se déconnecter' }).click();
    await expect(page).toHaveURL(/connexion/);
    viewer = 3;
    await page.goBack();
    await expect(page.getByText('Aucune conversation privée.')).toBeVisible();
    await expect(page.getByText('Texte privé')).toHaveCount(0);
  }
});
