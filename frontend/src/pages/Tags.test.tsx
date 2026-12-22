import {
  act,
  cleanup,
  fireEvent,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, beforeEach, it, expect, vi } from 'vitest';
import { ACCOUNT, fetchMock, jsonResponse, renderApp } from './auth-test-utils';

beforeEach(() => {
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) =>
    url === '/api/v1/notifications/unread-count' ||
    url === '/api/v1/conversations/unread-count'
      ? Promise.resolve(jsonResponse(200, { unreadCount: 0 }))
      : fetchMock(url, init),
  );
  fetchMock.mockReset().mockResolvedValueOnce(jsonResponse(200, ACCOUNT));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function post(id: number, mimeType: string) {
  return {
    id,
    userId: 2,
    author: { id: 2, username: 'Alice', avatarUrl: null },
    caption: '#été',
    publishedAt: '2026-12-19T13:00:00.000Z',
    updatedAt: '2026-12-19T13:00:00.000Z',
    version: 1,
    media: {
      url: '/api/v1/posts/' + id + '/media',
      size: 128,
      mimeType,
      width: null,
      height: null,
    },
  };
}

it('should_search_and_open_the_selected_tag_with_cursor_pagination', async () => {
  fetchMock.mockImplementation(async (url) => {
    const path = String(url);
    if (path.includes('/search?'))
      return jsonResponse(200, { items: [{ name: 'été' }] });
    if (path.includes('/trending?'))
      return jsonResponse(200, { items: [{ name: 'été', postCount: 2 }] });
    if (path.includes('cursor='))
      return jsonResponse(200, {
        items: [post(2, 'video/mp4')],
        nextCursor: null,
      });
    return jsonResponse(200, {
      items: [post(1, 'image/webp')],
      nextCursor: 'abc%7C1',
    });
  });
  const router = renderApp('/tendances');
  await screen.findByText('2 publications');
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: '#ét' } });
  fireEvent.click(screen.getByRole('button', { name: 'Lancer la recherche' }));
  await screen.findByText('Résultats pour « ét »');
  expect(router.state.location.search).toBe('?q=%C3%A9t');
  fireEvent.click(await screen.findByText('#été'));
  const more = await screen.findByText('Voir plus');
  fireEvent.click(more);
  await waitFor(() =>
    expect(
      screen.getAllByRole('link', { name: 'Voir la publication de Alice' }),
    ).toHaveLength(2),
  );
  await screen.findByText('Tendances de la semaine');
  expect(fetchMock.mock.calls.map((args) => args[0])).toContain(
    '/api/v1/hashtags/%C3%A9t%C3%A9/posts?limit=20&cursor=abc%257C1',
  );
});
it('should_retry_when_trends_unavailable', async () => {
  fetchMock
    .mockRejectedValueOnce(new Error())
    .mockResolvedValueOnce(jsonResponse(200, { items: [] }));
  renderApp('/tendances');
  fireEvent.click(await screen.findByText('Réessayer'));
  expect(
    await screen.findByText('Aucune tendance cette semaine.'),
  ).toBeDefined();
});
it('should_handle_invalid_tag_names_without_requesting_posts', async () => {
  fetchMock.mockResolvedValueOnce(jsonResponse(200, { items: [] }));
  renderApp('/tendances/_');
  await screen.findByText('Hashtag invalide.');
  expect(fetchMock).toHaveBeenCalledTimes(2);
});
it('should_display_empty_search_when_the_prefix_is_not_found', async () => {
  fetchMock.mockResolvedValueOnce(jsonResponse(200, { items: [] }));
  renderApp('/tendances?q=absent');
  expect(await screen.findByText('Aucun hashtag trouvé.')).toBeDefined();
});

it('should_retry_an_empty_gallery_after_a_network_error', async () => {
  fetchMock.mockImplementation(async (url) =>
    String(url).includes('/trending')
      ? jsonResponse(200, { items: [{ name: 'voyage', postCount: 1 }] })
      : jsonResponse(503, {}),
  );
  renderApp('/tendances/voyage');
  await screen.findByText('1 publication');
  const button = await screen.findByText('Réessayer');
  fetchMock.mockResolvedValueOnce(
    jsonResponse(200, { items: [], nextCursor: null }),
  );
  fireEvent.click(button);
  await screen.findByText('Aucune publication visible pour ce hashtag.');
});
it('should_link_valid_tags_in_captions_and_leave_invalid_ones_as_text', async () => {
  fetchMock.mockImplementation(async (url) =>
    String(url).includes('/trending')
      ? jsonResponse(200, { items: [] })
      : jsonResponse(200, {
          items: [{ ...post(1, 'image/webp'), caption: 'Sortie #Été et #_' }],
          nextCursor: null,
        }),
  );
  renderApp('/');
  expect(await screen.findByRole('link', { name: '#Été' })).toHaveProperty(
    'pathname',
    '/tendances/%C3%A9t%C3%A9',
  );
  expect(screen.queryByRole('link', { name: '#_' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Lancer la recherche' }));
  await screen.findByText('Aucune tendance cette semaine.');
});

it('should_keep_the_current_gallery_when_loading_more_fails', async () => {
  let followups = 0;
  fetchMock.mockImplementation(async (url) => {
    const path = String(url);
    if (path.includes('/trending')) return jsonResponse(200, { items: [] });
    if (!path.includes('cursor='))
      return jsonResponse(200, {
        items: [post(1, 'image/webp')],
        nextCursor: 'abc%7C1',
      });
    followups++;
    if (followups === 1) throw new Error('offline');
    return jsonResponse(200, {
      items: [post(2, 'image/webp')],
      nextCursor: null,
    });
  });
  renderApp('/tendances/ete');
  fireEvent.click(await screen.findByText('Voir plus'));
  const retry = await screen.findByText('Réessayer');
  expect(
    screen.getAllByRole('link', { name: 'Voir la publication de Alice' }),
  ).toHaveLength(1);
  fireEvent.click(retry);
  await waitFor(() =>
    expect(
      screen.getAllByRole('link', { name: 'Voir la publication de Alice' }),
    ).toHaveLength(2),
  );
  expect(followups).toBe(2);
});

it('should_hide_previous_media_when_reopening_a_tag_until_access_is_confirmed', async () => {
  let fail!: (cause: Error) => void;
  const request = new Promise<Response>((resolve, reject) => {
    fail = reject;
  });
  let calls = 0;
  fetchMock.mockImplementation(async (url) => {
    if (String(url).includes('/trending'))
      return jsonResponse(200, { items: [] });
    calls++;
    if (calls > 1) return request;
    return jsonResponse(200, {
      items: [post(1, 'image/webp')],
      nextCursor: null,
    });
  });
  const router = renderApp('/tendances/ete');
  const label = { name: 'Voir la publication de Alice' };
  await screen.findByRole('link', label);
  await act(async () => {
    await router.navigate('/tendances');
  });
  expect(screen.queryByRole('link', label)).toBeNull();
  await act(async () => {
    await router.navigate(-1);
  });
  await waitFor(() => expect(calls).toBe(2));
  expect(screen.queryByRole('link', label)).toBeNull();
  fail(new Error('offline'));
  await screen.findByText('Impossible de charger les publications.');
  expect(screen.queryByRole('link', label)).toBeNull();
});
