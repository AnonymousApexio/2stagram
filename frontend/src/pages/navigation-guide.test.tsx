import { afterEach, beforeEach, it, expect, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { ACCOUNT, jsonResponse, renderApp } from './auth-test-utils';
const count = '/api/v1/conversations/unread-count';
const at = '2026-12-19T13:00:00.000Z';
const member = { id: 7, username: 'Python', avatarUrl: null };
const post = {
  id: 3,
  author: member,
  userId: 7,
  caption: 'Photo',
  publishedAt: at,
  updatedAt: at,
  version: 1,
  media: {
    url: '/api/v1/posts/3/media',
    mimeType: 'image/webp',
    size: 120,
    width: 4,
    height: 3,
  },
};
const frame = {
  ...post,
  id: 4,
  media: null,
  caption: 'Cadre',
  sourcePostId: 3,
  rootPostId: 3,
  root: post,
  source: { id: 3, author: member, caption: 'Photo' },
};
const api = vi.fn<typeof fetch>();
const total = vi.fn<() => Response>();
const collection = vi.fn<() => Response>();
const page = (items: unknown[], nextCursor: string | null = null) =>
  jsonResponse(200, { items, nextCursor });
beforeEach(() => {
  total
    .mockReset()
    .mockImplementation(() => jsonResponse(200, { unreadCount: 0 }));
  collection.mockReset().mockImplementation(() => page([]));
  api.mockReset().mockImplementation(async (url, init) => {
    const path = String(url);
    if (path.endsWith('/auth/me')) return jsonResponse(200, ACCOUNT);
    if (path === count) return total();
    if (path.endsWith('/notifications/unread-count'))
      return jsonResponse(200, { unreadCount: 0 });
    if (path.includes('/hashtags/search?'))
      return jsonResponse(200, { items: [{ name: 'python' }] });
    if (path.includes('/users?')) return page([member]);
    if (path.includes('/users/me/')) return collection();
    if (path.includes('/users/'))
      return jsonResponse(200, {
        ...member,
        id: path.includes('Other') ? 2 : 7,
        bio: null,
        createdAt: at,
        friendsCount: 0,
        posts: [],
        nextCursor: null,
      });
    if (path.includes('/conversations?'))
      return page([{ conversationId: 1, username: 'Alice', unreadCount: 1 }]);
    if (path.includes('/messages?'))
      return page([
        {
          messageId: 1,
          sentAt: at,
          mine: false,
          body: 'Salut',
          unavailable: false,
        },
      ]);
    if (init?.method === 'DELETE' || path.endsWith('/read'))
      return new Response(null, { status: 204 });
    if (path.includes('/posts?')) return page([post]);
    if (path.includes('/trending')) return jsonResponse(200, { items: [] });
    return page([]);
  });
  vi.stubGlobal('fetch', api);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
async function link(name: string) {
  return screen.findByRole('link', { name });
}
async function search(q: string) {
  const input = await screen.findByRole('searchbox');
  fireEvent.change(input, { target: { value: q } });
  fireEvent.submit(input.closest('form')!);
}
it('should_query_both_categories_for_a_plain_prefix', async () => {
  renderApp('/notifications');
  await search(' Py ');
  expect((await link('Python')).getAttribute('href')).toBe('/profil/Python');
  await link('#python');
});
it('should_avoid_member_search_for_hash_and_reject_short_prefixes', async () => {
  renderApp('/notifications');
  for (const q of ['', ' P ', '#a', ' # ']) {
    await search(q);
    await screen.findByText(/2 caractères/);
  }
  expect(
    api.mock.calls.some(([url]) => /users\?|hashtags/.test(String(url))),
  ).toBe(false);
  await search('#py');
  await link('#python');
  expect(api.mock.calls.some(([url]) => String(url).includes('/users?'))).toBe(
    false,
  );
});
it('should_show_the_server_total_and_refresh_it_after_reading', async () => {
  total.mockReturnValueOnce(jsonResponse(200, { unreadCount: 36 }));
  renderApp('/messages?conversation=1');
  const menu = await link('Messages');
  await waitFor(() => expect(menu.textContent).toBe('Messages36'));
  fireEvent.click(
    await screen.findByRole('button', { name: 'Marquer comme lu' }),
  );
  await waitFor(() => expect(menu.textContent).toBe('Messages'));
  expect(total).toHaveBeenCalledTimes(2);
});
it('should_hide_the_badge_on_failure', async () => {
  total.mockReturnValueOnce(jsonResponse(503, {}));
  renderApp('/notifications');
  await link('Messages');
  await waitFor(() => expect(total).toHaveBeenCalledOnce());
  expect((await link('Messages')).textContent).toBe('Messages');
});
it('should_link_the_feed_avatar_and_username', async () => {
  renderApp('/');
  const a = await link('Profil de Python');
  expect(a.getAttribute('href')).toBe('/profil/Python');
  expect(a.textContent).toContain('Python');
  expect(a.querySelector('[aria-hidden],img')).toBeTruthy();
});
it('should_page_private_saved_posts_from_the_profile', async () => {
  collection.mockReturnValueOnce(page([{ ...post, saved: true }], 'more'));
  renderApp('/profil/Python');
  fireEvent.click(await link('Enregistré'));
  expect((await link('Voir la publication · Photo')).getAttribute('href')).toBe(
    '/publications/3',
  );
  fireEvent.click(await screen.findByRole('button', { name: 'Voir plus' }));
  await waitFor(() => expect(collection).toHaveBeenCalledTimes(2));
  fireEvent.click(await link('Publications'));
  await screen.findByText('Aucune publication visible.');
});
it('should_never_request_private_tabs_for_a_third_party', async () => {
  renderApp('/profil/Other?onglet=enregistre');
  await screen.findByText('Aucune publication visible.');
  expect(screen.queryByText('Enregistré')).toBeNull();
  expect(collection).not.toHaveBeenCalled();
});
it('should_link_only_visible_originals_and_confirm_removal', async () => {
  collection.mockReturnValueOnce(
    page([frame, { ...frame, id: 5, root: null, source: null }]),
  );
  renderApp('/profil/Python');
  fireEvent.click(await link('Mes republications'));
  expect(
    (await link('Voir la publication d’origine')).getAttribute('href'),
  ).toBe('/publications/3');
  expect(screen.getByText('Publication indisponible').closest('a')).toBeNull();
  fireEvent.click(
    screen.getAllByRole('button', { name: 'Supprimer le repartage' })[0]!,
  );
  fireEvent.click(
    await screen.findByRole('button', { name: 'Confirmer la suppression' }),
  );
  await screen.findByText('Aucun repartage.');
  expect(
    api.mock.calls.some(
      ([url, init]) => url === '/api/v1/posts/4' && init?.method === 'DELETE',
    ),
  ).toBe(true);
});

it('should_reject_a_short_direct_search_without_data_requests', async () => {
  renderApp('/recherche?q=x');
  await screen.findByText(/2 et 100/);
  expect(
    api.mock.calls.some(([url]) => /users[?]|hashtags/.test(String(url))),
  ).toBe(false);
});
it('should_preserve_the_other_tab_when_removal_is_denied', async () => {
  collection.mockReturnValueOnce(page([frame]));
  api.mockImplementationOnce(async () => jsonResponse(200, ACCOUNT));
  renderApp('/profil/Python?onglet=republications');
  const button = await screen.findByRole('button', {
    name: 'Supprimer le repartage',
  });
  fireEvent.click(button);
  fireEvent.click(screen.getByText('Annuler'));
  expect(api.mock.calls.some(([, init]) => init?.method === 'DELETE')).toBe(
    false,
  );
  fireEvent.click(screen.getByText('Supprimer le repartage'));
  api.mockResolvedValueOnce(jsonResponse(404, {}));
  fireEvent.click(screen.getByText('Confirmer la suppression'));
  await screen.findByText('Aucun repartage.');
  expect(screen.queryByText('Cadre')).toBeNull();
  expect((await link('Enregistré')).getAttribute('href')).toContain(
    'onglet=enregistre',
  );
});
it('should_not_load_the_private_gallery_for_a_guest', async () => {
  api.mockResolvedValueOnce(jsonResponse(401, {}));
  renderApp('/profil/Python?onglet=republications');
  await screen.findByText('Aucune publication visible.');
  expect(screen.queryByText('Mes republications')).toBeNull();
  expect(collection).not.toHaveBeenCalled();
});
it('should_never_request_external_avatar_urls_on_feed_cards', async () => {
  const original = api.getMockImplementation()!;
  api.mockImplementation(async (url, init) =>
    String(url).includes('/posts?')
      ? page([
          {
            ...post,
            author: { ...member, avatarUrl: 'https://invalid.test/a' },
          },
        ])
      : original(url, init),
  );
  renderApp('/');
  const author = await link('Profil de Python');
  expect(author.querySelector('img')).toBeNull();
});

it('should_hide_previous_saved_media_when_continuation_is_forbidden', async () => {
  collection
    .mockReturnValueOnce(page([{ ...post, saved: true }], 'next'))
    .mockReturnValueOnce(jsonResponse(403, {}));
  renderApp('/profil/Python?onglet=enregistre');
  await link('Voir la publication · Photo');
  fireEvent.click(await screen.findByText('Voir plus'));
  await screen.findByRole('alert');
  expect(screen.queryByAltText('Photo')).toBeNull();
  fireEvent.click(screen.getByText('Réessayer'));
  await screen.findByText('Aucune publication enregistrée.');
  expect(screen.queryByAltText('Photo')).toBeNull();
});
it('should_handle_one_unread_and_a_long_tag_outside_username_limits', async () => {
  total.mockReturnValueOnce(jsonResponse(200, { unreadCount: 1 }));
  renderApp('/notifications');
  await screen.findByLabelText('1 message non lu');
  await search('p'.repeat(31));
  await link('#python');
  expect(api.mock.calls.some(([url]) => String(url).includes('/users?'))).toBe(
    false,
  );
});
it('should_reject_a_short_tag_in_a_direct_url', async () => {
  renderApp('/tendances?q=%23x');
  await screen.findByText(/2 caractères/);
  expect(api.mock.calls.some(([url]) => String(url).includes('hashtags'))).toBe(
    false,
  );
});
it('should_recheck_a_stale_reshare_without_losing_video_controls', async () => {
  const video = {
    ...frame,
    root: { ...post, media: { ...post.media, mimeType: 'video/mp4' } },
  };
  collection.mockImplementation(() => page([video]));
  renderApp('/profil/Python?onglet=republications');
  const button = await screen.findByText('Supprimer le repartage');
  const player = screen.getByLabelText('Publication de Python');
  expect(player.closest('a')).toBeNull();
  fireEvent.click(button);
  api.mockResolvedValueOnce(jsonResponse(412, {}));
  fireEvent.click(screen.getByText('Confirmer la suppression'));
  await screen.findByText(/Suppression non confirmée/);
  expect(collection).toHaveBeenCalledTimes(2);
  expect(screen.queryByText('Confirmer la suppression')).toBeNull();
});
it('should_keep_member_navigation_when_viewing_another_profile', async () => {
  renderApp('/profil/Other');
  await screen.findByText('Aucune publication visible.');
  expect((await link('Mon profil')).getAttribute('href')).toBe(
    '/profil/' + encodeURIComponent(ACCOUNT.username),
  );
  expect(screen.getByRole('searchbox')).toBeTruthy();
  expect(await link('Messages')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Ajouter en ami' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Bloquer' })).toBeTruthy();
});
it('should_link_hashtags_inside_reshared_root_captions', async () => {
  const original = api.getMockImplementation()!;
  api.mockImplementation(async (url, init) =>
    String(url).includes('/posts?')
      ? page([
          {
            ...frame,
            root: { ...post, caption: 'Photo #soleil' },
          },
        ])
      : original(url, init),
  );
  renderApp('/');
  expect((await link('#soleil')).getAttribute('href')).toBe(
    '/tendances/soleil',
  );
});
it('should_show_member_avatar_and_shortcuts_panel_on_home', async () => {
  const original = api.getMockImplementation()!;
  api.mockImplementation(async (url, init) =>
    String(url).endsWith('/auth/me')
      ? jsonResponse(200, {
          ...ACCOUNT,
          avatarUrl: '/api/v1/users/Python/avatar',
        })
      : original(url, init),
  );
  renderApp('/');
  const panel = await screen.findByRole('complementary', {
    name: 'Mon compte',
  });
  await waitFor(() =>
    expect(panel.querySelector('img')?.getAttribute('src')).toBe(
      '/api/v1/users/Python/avatar',
    ),
  );
  expect((await link('Mes repartages')).getAttribute('href')).toBe(
    '/mes-repartages',
  );
  expect((await link('Enregistrements')).getAttribute('href')).toBe(
    '/enregistrements',
  );
  expect((await link('Amis')).getAttribute('href')).toBe('/amis');
  expect((await link('Paramètres')).getAttribute('href')).toBe('/parametres');
});
