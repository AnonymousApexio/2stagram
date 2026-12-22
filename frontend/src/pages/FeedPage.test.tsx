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

const detail = '/publications/3';
const empty = { items: [], nextCursor: null };

function reply(body: unknown, status = 200) {
  api.mockResolvedValueOnce(jsonResponse(status, body));
}
beforeEach(() => {
  api.mockReset();
  vi.stubGlobal('fetch', (url: string) =>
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
            ? Promise.resolve(jsonResponse(200, { items: [] }))
            : url === '/api/v1/auth/me'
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
      private readonly signal: (visible: boolean) => void;
      private pagination = false;
      constructor(callback: (entries: { isIntersecting: boolean }[]) => void) {
        this.signal = (visible) => callback([{ isIntersecting: visible }]);
      }
      observe(target: Element) {
        if (!target.textContent?.includes('Voir plus')) return;
        this.pagination = true;
        notify = this.signal;
        observe(target);
      }
      disconnect() {
        if (this.pagination) disconnect();
      }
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
it('should_avoid_request_when_post_id_is_invalid', async () => {
  mount('/publications/0');
  await screen.findByText(/indisponible/);
  expect(api).not.toHaveBeenCalled();
});
it('should_retry_when_detail_is_unavailable_temporarily', async () => {
  reply({}, 500);
  mount(detail);
  reply({
    post: {
      ...post,
      media: { ...media, mimeType: 'video/mp4' },
      author: { ...post.author, avatarUrl: '/avatar' },
    },
  });
  await click('Réessayer');
  expect((await screen.findByLabelText('Publication de Alice')).tagName).toBe(
    'VIDEO',
  );
});

it('should_hide_revoked_media_when_returning_to_the_feed', async () => {
  reply({ items: [post], nextCursor: null });
  mount('/');
  reply({}, 404);
  fireEvent.click(
    await screen.findByRole('link', { name: /Voir la publication/ }),
  );
  await screen.findByText(/indisponible/);
  reply({}, 503);
  fireEvent.click(screen.getByText('Retour au fil'));
  await screen.findByText(/Impossible de charger le fil/);
  expect(screen.queryByText('Bonsoir')).toBeNull();
});
const frame = {
  ...other,
  author: { ...other.author, id: 8, username: 'Bob' },
  userId: 8,
  caption: null,
  media: null,
  sourcePostId: post.id,
  rootPostId: post.id,
  source: { id: post.id, author: post.author, caption: post.caption },
  root: post,
};

it.each([200, 404])(
  'should_hide_previous_source_while_reopening_feed_after_detail_status_%i',
  async (status) => {
    reply({ items: [post, frame], nextCursor: null });
    const router = mount('/');
    await screen.findByText('Voir la publication d’origine');
    reply(status === 200 ? { post: frame } : {}, status);
    fireEvent.click(
      screen.getByRole('link', {
        name:
          status === 200
            ? 'Voir la publication de Bob'
            : 'Voir la publication de Alice',
      }),
    );
    await screen.findByText(
      status === 200 ? 'Publication' : 'Cette publication est indisponible.',
    );
    if (status === 200)
      await screen.findByText('Voir la publication d’origine');
    let finish!: (r: Response) => void;
    api.mockReturnValueOnce(
      new Promise<Response>((resolve) => {
        finish = resolve;
      }),
    );
    fireEvent.click(screen.getByText('Retour au fil'));
    await screen.findByRole('heading', { name: 'Accueil' });
    await waitFor(() => expect(api).toHaveBeenCalledTimes(3));
    expect(router.state.location.pathname).toBe('/');
    expect(screen.queryAllByText('Bonsoir')).toHaveLength(0);
    expect(screen.queryByText('Voir la publication d’origine')).toBeNull();
    expect(screen.queryAllByRole('img')).toHaveLength(0);
    finish(
      jsonResponse(200, {
        items: [{ ...frame, root: null, source: null }],
        nextCursor: null,
      }),
    );
    await screen.findByText('Publication indisponible');
    expect(screen.queryByText('Voir la publication d’origine')).toBeNull();
    expect(screen.queryByText('Bonsoir')).toBeNull();
  },
);
it('should_not_restore_cached_sources_when_feed_revalidation_fails', async () => {
  reply({ items: [frame], nextCursor: null });
  mount('/');
  await screen.findByText('Voir la publication d’origine');
  reply({ post: frame });
  fireEvent.click(screen.getByText('Voir le détail'));
  await screen.findByRole('heading', { name: 'Publication' });
  await screen.findByText('Voir la publication d’origine');
  reply({}, 503);
  fireEvent.click(screen.getByText('Retour au fil'));
  await screen.findByText(/Impossible de charger le fil/);
  expect(screen.queryByText('Bonsoir')).toBeNull();
  expect(screen.queryByText('Voir la publication d’origine')).toBeNull();
  expect(screen.queryByRole('img')).toBeNull();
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
