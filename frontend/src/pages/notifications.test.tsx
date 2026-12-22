import { afterEach, beforeEach, it, expect, vi } from 'vitest';
import {
  cleanup,
  fireEvent,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import type { NotificationView } from '@2stagram/shared';
import { renderApp, jsonResponse, ACCOUNT } from './auth-test-utils';

const api = vi.fn<typeof fetch>();
const counts = vi.fn<() => Response>();
const pages = vi.fn<() => Response>();
const patch = vi.fn<() => Response | Promise<Response>>();
const at = '2026-12-19T13:00:00.000Z';
const actor = { id: 8, username: 'Alice' };
const comment: NotificationView = {
  id: 5,
  type: 'comment',
  actor,
  postId: 3,
  isRead: false,
  createdAt: at,
};
const moderation: NotificationView = {
  id: 4,
  type: 'moderation',
  actor: null,
  postId: null,
  isRead: false,
  createdAt: at,
};
const post = {
  id: 3,
  userId: 8,
  author: { ...actor, avatarUrl: null },
  caption: 'Voyage',
  publishedAt: at,
  updatedAt: at,
  version: 1,
  media: {
    url: '/api/v1/posts/3/media',
    mimeType: 'image/webp',
    size: 10,
    width: 20,
    height: 30,
  },
};
function page(items: NotificationView[], nextCursor: string | null = null) {
  return jsonResponse(200, { items, nextCursor });
}
function count(unreadCount: number) {
  return jsonResponse(200, { unreadCount });
}
const countPath = '/api/v1/notifications/unread-count';
const listPath = '/api/v1/notifications?limit=20';
function open() {
  return renderApp('/notifications');
}
function badge() {
  return screen.getByRole('link', { name: /Notifications/ });
}
async function click(name: string | RegExp) {
  fireEvent.click(await screen.findByRole('button', { name }));
}
beforeEach(() => {
  counts.mockReset().mockImplementation(() => count(1));
  pages.mockReset().mockImplementation(() => page([comment]));
  patch
    .mockReset()
    .mockImplementation(() => new Response(null, { status: 204 }));
  api.mockReset().mockImplementation(async (url, init) => {
    if (url === '/api/v1/auth/me') return jsonResponse(200, ACCOUNT);
    if (url === '/api/v1/conversations/unread-count') return count(0);
    if (url === countPath) return counts();
    if (String(url).startsWith(listPath)) return pages();
    if (init?.method === 'PATCH') return patch();
    if (url === '/api/v1/posts/3/reaction')
      return jsonResponse(200, {
        likeCount: 0,
        dislikeCount: 0,
        myReaction: null,
      });
    if (url === '/api/v1/posts/3') return jsonResponse(200, { post });
    if (url === '/api/v1/posts/3/comments?limit=20') return page([]);
    return jsonResponse(404, { code: 'NOT_FOUND' });
  });
  vi.stubGlobal('fetch', api);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('should_require_a_session_before_requesting_list_or_count', async () => {
  api.mockResolvedValueOnce(
    jsonResponse(401, { code: 'AUTHENTICATION_FAILED' }),
  );
  const router = open();
  await screen.findByRole('heading', { name: '2stagram' });
  expect(router.state.location.pathname).toBe('/connexion');
  expect(api).toHaveBeenCalledOnce();
});
it('should_render_an_empty_list_without_badge_when_count_is_zero', async () => {
  counts.mockImplementation(() => count(0));
  pages.mockImplementation(() => page([]));
  open();
  await screen.findByText(/Aucune notification/);
  expect(badge().textContent).toBe('Notifications');
  expect(screen.getByText('0 non lues')).toBeTruthy();
  expect(counts).toHaveBeenCalledOnce();
  expect(screen.queryByText('Voir plus')).toBeNull();
});
it('should_retry_failed_reads_without_inventing_a_count', async () => {
  counts.mockReturnValueOnce(jsonResponse(503, {}));
  pages.mockReturnValueOnce(jsonResponse(400, {}));
  open();
  await screen.findByText(/Impossible de charger/);
  expect(screen.queryByText('0 non lues')).toBeNull();
  await click('Réessayer le compteur');
  await screen.findByText('1 non lue');
  await click('Réessayer');
  await screen.findByText('Alice');
  expect(badge().textContent).toBe('Notifications1');
});
it('should_keep_server_order_and_cursor_when_more_rows_arrive_or_fail', async () => {
  pages
    .mockReturnValueOnce(page([comment, moderation], 'd%7C4'))
    .mockReturnValueOnce(jsonResponse(503, {}))
    .mockReturnValueOnce(
      page([
        moderation,
        {
          ...comment,
          id: 3,
          type: 'reply',
          actor: null,
          postId: null,
          isRead: true,
        },
      ]),
    );
  counts.mockImplementation(() => count(2));
  open();
  await click('Voir plus');
  await screen.findByText(/charger la suite/);
  expect(screen.getAllByRole('listitem')).toHaveLength(2);
  await click('Réessayer');
  await screen.findByText(/Contenu indisponible/);
  const items = screen.getAllByRole('listitem');
  expect(items).toHaveLength(3);
  expect(items[0]?.textContent).toContain('Alice');
  expect(items[1]?.textContent).toContain('Notification de modération');
  expect(items[2]?.textContent).toContain('Un membre');
  expect(
    api.mock.calls.filter(([url]) => url === listPath + '&cursor=d%257C4'),
  ).toHaveLength(2);
  expect(screen.queryByText('Voir plus')).toBeNull();
});
it('should_wait_for_one_acknowledgement_and_reload_the_actual_total_when_double_clicked', async () => {
  let finish!: (response: Response) => void;
  patch.mockReturnValueOnce(
    new Promise<Response>((resolve) => {
      finish = resolve;
    }),
  );
  counts.mockReturnValueOnce(count(9)).mockReturnValueOnce(count(9));
  const router = open();
  const button = await screen.findByText('Marquer comme lue');
  fireEvent.click(button);
  fireEvent.click(button);
  await waitFor(() => expect(patch).toHaveBeenCalledOnce());
  expect(button).toHaveProperty('disabled', true);
  expect(badge().textContent).toBe('Notifications9');
  finish(new Response(null, { status: 204 }));
  await screen.findByRole('link', { name: /a commenté votre publication/ });
  await waitFor(() => expect(counts).toHaveBeenCalledTimes(2));
  expect(badge().textContent).toBe('Notifications9');
  expect(router.state.location.pathname).toBe('/notifications');
  const calls = api.mock.calls.filter(([, init]) => init?.method === 'PATCH');
  expect(calls).toHaveLength(1);
  expect(calls[0]?.[0]).toBe('/api/v1/notifications/5/read');
  expect(calls[0]?.[1]?.headers).toMatchObject({ 'X-CSRF-Protection': '1' });
  expect(calls[0]?.[1]?.body).toBeUndefined();
});
it('should_open_a_visible_publication_and_its_comments_after_marking_the_row', async () => {
  counts.mockReturnValueOnce(count(1)).mockReturnValueOnce(count(0));
  const router = open();
  await click(/Alice a commenté votre publication/);
  await screen.findByText('Voyage');
  await screen.findByText(/Aucun commentaire/);
  expect(router.state.location.pathname).toBe('/publications/3');
  expect(badge().textContent).toBe('Notifications');
  expect(patch).toHaveBeenCalledOnce();
  expect(
    api.mock.calls.some(([url]) => url === '/api/v1/posts/3/comments?limit=20'),
  ).toBe(true);
});
it('should_never_expose_moderators_or_create_fake_message_links', async () => {
  pages.mockReturnValueOnce(
    page([
      moderation,
      { ...comment, id: 6, postId: null, type: 'message', isRead: true },
    ]),
  );
  counts.mockReturnValueOnce(count(1)).mockReturnValueOnce(count(0));
  const router = open();
  await click(/Notification de modération/);
  await screen.findByText('0 non lues');
  expect(router.state.location.pathname).toBe('/notifications');
  expect(screen.queryByRole('button', { name: /modération/ })).toBeNull();
  const rows = screen.getAllByRole('listitem');
  expect(within(rows[0]!).queryByRole('link')).toBeNull();
  expect(
    within(rows[1]!)
      .getAllByRole('link')
      .map((a) => a.getAttribute('href')),
  ).toEqual(['/profil/Alice']);
  expect(screen.getByText(/envoyé un message/)).toBeTruthy();
});
it('should_reject_a_moderator_identity_in_an_invalid_payload', async () => {
  pages.mockReturnValueOnce(
    jsonResponse(200, { items: [{ ...moderation, actor }], nextCursor: null }),
  );
  open();
  await screen.findByText(/Impossible de charger/);
  expect(screen.queryByText('Alice')).toBeNull();
});
it('should_link_read_rows_only_to_available_targets', async () => {
  pages.mockReturnValueOnce(
    page([
      { ...comment, type: 'friend_request', postId: null, isRead: true },
      {
        ...comment,
        type: 'friend_accepted',
        id: 10,
        postId: null,
        actor: null,
        isRead: true,
      },
      { ...comment, type: 'like', id: 11, postId: null, isRead: true },
      { ...comment, type: 'reshare', id: 12, isRead: true },
    ]),
  );
  open();
  await screen.findByText(/Contenu indisponible/);
  const links = within(screen.getByRole('list')).getAllByRole('link');
  expect(links.map((link) => link.getAttribute('href'))).toEqual([
    '/profil/Alice',
    '/amis',
    '/profil/Alice',
    '/profil/Alice',
    '/publications/3',
  ]);
  expect(patch).not.toHaveBeenCalled();
});
it.each([403, 503, 200])(
  'should_preserve_unread_status_when_patch_returns_%s',
  async (status) => {
    patch.mockReturnValueOnce(jsonResponse(status, {}));
    const router = open();
    await click(/Alice/);
    const error = await screen.findByRole('alert');
    expect(error.textContent).toContain(
      status === 403 ? 'non autorisée' : 'non confirmée',
    );
    expect(router.state.location.pathname).toBe('/notifications');
    expect(screen.getByText('Marquer comme lue')).toBeTruthy();
    expect(counts).toHaveBeenCalledOnce();
  },
);
it('should_keep_a_row_unread_when_the_acknowledgement_is_unreadable', async () => {
  patch.mockReturnValueOnce(new Response('invalid'));
  open();
  await click('Marquer comme lue');
  await screen.findByText(/Lecture non confirmée/);
  expect(badge().textContent).toBe('Notifications1');
  expect(screen.getByText('Marquer comme lue')).toBeTruthy();
});
it('should_hide_the_old_badge_when_count_refresh_fails_after_acknowledgement', async () => {
  counts
    .mockReturnValueOnce(count(2))
    .mockReturnValueOnce(jsonResponse(503, {}))
    .mockReturnValueOnce(count(1));
  pages.mockReturnValueOnce(page([comment, moderation]));
  open();
  await click('Marquer comme lue');
  await screen.findByText('Réessayer le compteur');
  expect(badge().textContent).toBe('Notifications');
  expect(
    screen.getByRole('link', { name: /a commenté votre publication/ }),
  ).toBeTruthy();
  expect(screen.getByRole('button', { name: /modération/ })).toBeTruthy();
  await click('Réessayer le compteur');
  await screen.findByText('1 non lue');
  expect(badge().textContent).toBe('Notifications1');
});
it('should_clear_hidden_rows_and_retry_count_on_opaque_not_found', async () => {
  pages.mockReturnValueOnce(page([comment])).mockReturnValueOnce(page([]));
  counts.mockReturnValueOnce(count(1)).mockReturnValueOnce(count(0));
  patch.mockReturnValueOnce(
    jsonResponse(404, { code: 'NOTIFICATION_NOT_FOUND' }),
  );
  open();
  await click(/Alice/);
  await screen.findByText('Notification indisponible.');
  await screen.findByText('0 non lues');
  expect(screen.queryByText('Alice')).toBeNull();
  expect(screen.queryByText(/bloqué/)).toBeNull();
  expect(pages).toHaveBeenCalledTimes(2);
});

it('should_link_an_accessible_conversation_when_the_server_supplies_a_target', async () => {
  pages.mockReturnValueOnce(
    jsonResponse(200, {
      items: [
        {
          ...comment,
          postId: null,
          type: 'message',
          isRead: true,
          conversationId: 7,
        },
      ],
      nextCursor: null,
    }),
  );
  counts.mockReturnValueOnce(count(0));
  open();
  const link = await screen.findByRole('link', { name: /envoyé un message/ });
  expect(link.getAttribute('href')).toBe('/messages?conversation=7');
});

it('should_open_a_visible_actor_profile_independently_of_marking', async () => {
  open();
  await screen.findByText('Alice');
  const actorLink = screen.getByRole('link', { name: 'Profil de Alice' });
  expect(actorLink.getAttribute('href')).toBe('/profil/Alice');
  expect(actorLink.closest('button')).toBeNull();
  expect(patch).not.toHaveBeenCalled();
});
