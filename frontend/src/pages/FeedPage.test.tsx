import {
  act,
  cleanup,
  fireEvent,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, beforeEach, it, expect, vi } from 'vitest';
import type { Post } from '@2stagram/shared';
import { renderApp as mount, ACCOUNT, jsonResponse } from './auth-test-utils';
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

const empty = { items: [], nextCursor: null };

function reply(body: unknown, status = 200) {
  api.mockResolvedValueOnce(jsonResponse(status, body));
}
beforeEach(() => {
  api.mockReset();
  vi.stubGlobal('fetch', (url: string) =>
    url === '/api/v1/auth/me'
      ? Promise.resolve(jsonResponse(200, ACCOUNT))
      : api(url),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
async function click(name: string | RegExp) {
  fireEvent.click(await screen.findByRole('button', { name }));
}
it('should_keep_loaded_posts_when_pagination_fails_and_retry_the_opaque_cursor', async () => {
  reply({ items: [post], nextCursor: 'a%7Cb' });
  mount('/');
  expect(
    await screen.findByRole('heading', { name: 'Accueil', level: 1 }),
  ).toBeTruthy();
  await screen.findByText('Bonsoir');
  reply({}, 500);
  await click('Voir plus');
  await screen.findByRole('alert');
  expect(screen.getByText('Bonsoir')).toBeTruthy();
  reply({ items: [post, other], nextCursor: null });
  await click('Réessayer');
  await screen.findByText('Deuxième');
  expect(screen.getAllByText('Bonsoir')).toHaveLength(1);
  expect(api.mock.calls[2]?.[0]).toBe('/api/v1/posts?limit=20&cursor=a%257Cb');
  expect(screen.queryByText('Voir plus')).toBeNull();
  reply(empty);
  await click('Actualiser');
  await screen.findByText(/Aucune publication/);
  expect(screen.queryByText('Bonsoir')).toBeNull();
});
it('should_stop_auto_loading_when_pagination_fails_until_manual_retry', async () => {
  const disconnect = vi.fn();
  const observe = vi.fn();
  let notify!: (visible: boolean) => void;
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(callback: (entries: { isIntersecting: boolean }[]) => void) {
        notify = (visible) => callback([{ isIntersecting: visible }]);
      }
      observe = observe;
      disconnect = disconnect;
    },
  );
  reply({ items: [post], nextCursor: 'suite' });
  mount('/');
  await waitFor(() => expect(observe).toHaveBeenCalledOnce());
  notify(false);
  expect(api).toHaveBeenCalledTimes(1);
  reply({ items: [other], nextCursor: 'fin' });
  notify(true);
  await screen.findByText('Deuxième');
  await waitFor(() => expect(observe).toHaveBeenCalledTimes(2));
  expect(api.mock.calls[1]?.[0]).toBe('/api/v1/posts?limit=20&cursor=suite');
  reply({}, 503);
  notify(true);
  notify(true);
  await screen.findByRole('alert');
  expect(disconnect).toHaveBeenCalledTimes(2);
  notify(true);
  expect(api).toHaveBeenCalledTimes(3);
  expect(observe).toHaveBeenCalledTimes(2);
  reply(empty);
  await click('Réessayer');
  await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
  expect(api.mock.calls[3]?.[0]).toBe('/api/v1/posts?limit=20&cursor=fin');
  expect(observe).toHaveBeenCalledTimes(2);
  expect(screen.queryByText('Voir plus')).toBeNull();
});
it('should_restart_from_first_page_when_refreshing_a_paginated_feed', async () => {
  reply({ items: [post], nextCursor: 'ancien' });
  mount('/');
  reply({ items: [other], nextCursor: null });
  await click('Voir plus');
  await screen.findByText('Deuxième');
  reply({}, 503);
  await click('Actualiser');
  await screen.findByRole('alert');
  expect(screen.getByText('Deuxième')).toBeTruthy();
  reply({ items: [{ ...post, caption: 'Actualisé' }], nextCursor: 'nouveau' });
  await click('Réessayer');
  await screen.findByText('Actualisé');
  expect(api).toHaveBeenCalledTimes(4);
  expect(screen.queryByText('Deuxième')).toBeNull();
  reply(empty);
  await click('Voir plus');
  await waitFor(() =>
    expect(api.mock.calls[4]?.[0]).toBe(
      '/api/v1/posts?limit=20&cursor=nouveau',
    ),
  );
});
it('should_retry_when_initial_feed_fails', async () => {
  reply({}, 503);
  mount('/');
  reply({
    items: [
      {
        ...post,
        caption: null,
        author: { ...post.author, avatarUrl: '/avatar' },
        media: { ...media, mimeType: 'video/mp4' },
      },
    ],
    nextCursor: null,
  });
  await click('Réessayer');
  expect((await screen.findByLabelText('Publication de Alice')).tagName).toBe(
    'VIDEO',
  );
});

it.each([200, 503])(
  'should_hide_previous_posts_when_returning_before_status_%i',
  async (status) => {
    reply({ items: [post], nextCursor: null });
    const router = mount('/');
    await screen.findByText('Bonsoir');
    await act(async () => {
      await router.navigate('/inscription');
    });
    expect(screen.queryByText('Bonsoir')).toBeNull();
    let finish!: (response: Response) => void;
    api.mockReturnValueOnce(
      new Promise<Response>((resolve) => {
        finish = resolve;
      }),
    );
    await act(async () => {
      await router.navigate(-1);
    });
    await waitFor(() => expect(api).toHaveBeenCalledTimes(2));
    expect(screen.queryByText('Bonsoir')).toBeNull();
    expect(screen.queryByRole('img')).toBeNull();
    finish(jsonResponse(status, status === 200 ? empty : {}));
    await screen.findByText(
      status === 200 ? /Aucune publication/ : /Impossible de charger le fil/,
    );
    expect(screen.queryByText('Bonsoir')).toBeNull();
    expect(screen.queryByRole('img')).toBeNull();
  },
);
