import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { type Post } from '@2stagram/shared';
import { CURRENT_USER_KEY } from '../hooks/useCurrentUser';
import { feedKey } from '../hooks/usePost';
import { appRoutes } from '../router';

const media = {
  url: '/api/v1/posts/3/media',
  mimeType: 'image/webp',
  size: 10,
  width: 12,
  height: 10,
} as const;
const date = '2026-12-19T13:00:00.000Z';
const post: Post = {
  id: 3,
  author: { id: 7, username: 'Alice', avatarUrl: null },
  userId: 7,
  caption: 'Bonsoir',
  publishedAt: date,
  updatedAt: date,
  media,
  version: 4,
};
const other = {
  ...post,
  id: 5,
  caption: 'Deuxième',
  media: { ...media, url: '/api/v1/posts/5/media' },
};
const api = vi.fn<typeof fetch>();
const detail = '/publications/3';
const empty = { items: [], nextCursor: null };

function reply(body: unknown, status = 200) {
  api.mockResolvedValueOnce(
    new Response(status === 204 ? null : JSON.stringify(body), { status }),
  );
}
function mount(path: string, user = 7) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  client.setQueryData(CURRENT_USER_KEY, {
    id: user,
    username: 'Alice',
    email: 'alice@example.test',
    role: 'user',
  });
  const router = createMemoryRouter(appRoutes, { initialEntries: [path] });
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { client, router };
}
beforeEach(() => {
  api.mockReset();
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) =>
    url.endsWith('/reaction')
      ? Promise.resolve(
          Response.json({ likeCount: 0, dislikeCount: 0, myReaction: null }),
        )
      : url === '/api/v1/notifications/unread-count' ||
          url === '/api/v1/conversations/unread-count'
        ? Promise.resolve(Response.json({ unreadCount: 0 }))
        : url.startsWith('/api/v1/posts/3/comments?')
          ? Promise.resolve(Response.json({ items: [], nextCursor: null }))
          : url === '/api/v1/hashtags/trending?limit=8'
            ? Promise.resolve(Response.json({ items: [] }))
            : api(url, init),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
async function click(name: string | RegExp) {
  fireEvent.click(await screen.findByRole('button', { name }));
}
function calls(method: string) {
  return api.mock.calls
    .filter(([, init]) => init?.method === method)
    .map(([, init]) => init);
}

it('should_hide_actions_when_viewing_someone_else', async () => {
  reply({ post });
  mount(detail, 8);
  await screen.findByText('Bonsoir');
  expect(screen.queryByText('Modifier')).toBeNull();
  expect(screen.queryByText('Supprimer')).toBeNull();
});
it('should_delete_only_when_confirmed_and_return_to_feed', async () => {
  reply({ post });
  const { router } = mount(detail);
  await click('Supprimer');
  await click('Annuler');
  expect(calls('DELETE')).toHaveLength(0);
  await click('Supprimer');
  reply(null, 204);
  reply(empty);
  await click('Confirmer la suppression');
  await screen.findByText(/Aucune publication/);
  expect(router.state.location.pathname).toBe('/');
  expect(calls('DELETE')[0]?.headers).toMatchObject({ 'If-Match': '"4"' });
});
it('should_request_fresh_confirmation_when_delete_conflicts', async () => {
  reply({ post });
  mount(detail);
  await click('Supprimer');
  reply({}, 412);
  await click('Confirmer la suppression');
  await screen.findByText(/modifiée ailleurs/);
  reply({ post: { ...post, version: 7, caption: 'Changement' } });
  await click('Actualiser');
  await screen.findByText('Changement');
  expect(calls('DELETE')).toHaveLength(1);
});
it('should_remove_the_post_from_both_caches_when_delete_returns_404', async () => {
  reply({ post });
  const { client } = mount(detail);
  client.setQueryData(feedKey, {
    pages: [{ items: [post, other], nextCursor: null }],
    pageParams: [null],
  });
  await click('Supprimer');
  reply({}, 404);
  await click('Confirmer la suppression');
  await screen.findByText('Cette publication est indisponible.');
  await waitFor(() => expect(screen.queryByText('Bonsoir')).toBeNull());
  expect(client.getQueryData(['posts', 'detail', 3])).toBeNull();
  expect(client.getQueryData(feedKey)).toMatchObject({
    pages: [{ items: [other] }],
  });
  expect(screen.queryByText('Confirmer la suppression')).toBeNull();
});
it('should_allow_a_manual_retry_when_delete_fails_temporarily', async () => {
  reply({ post });
  mount(detail);
  await click('Supprimer');
  reply({}, 503);
  await click('Confirmer la suppression');
  await screen.findByText(/Suppression impossible/);
  expect(screen.getByText('Bonsoir')).toBeTruthy();
  expect(calls('DELETE')).toHaveLength(1);
  reply(null, 204);
  reply(empty);
  await click('Confirmer la suppression');
  await screen.findByText(/Aucune publication/);
  expect(calls('DELETE')).toHaveLength(2);
  expect(calls('DELETE')[1]?.headers).toMatchObject({ 'If-Match': '"4"' });
});
