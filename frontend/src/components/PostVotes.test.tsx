import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import { CURRENT_USER_KEY } from '../hooks/useCurrentUser';
import { ACCOUNT, jsonResponse, renderApp } from '../pages/auth-test-utils';
import { PostVotes } from './PostVotes';

const path = '/api/v1/posts/3/reaction';
const blank = { likeCount: 0, dislikeCount: 0, myReaction: null };
const liked = { likeCount: 6, dislikeCount: 1, myReaction: 'like' };
const disliked = { likeCount: 5, dislikeCount: 2, myReaction: 'dislike' };
const post = {
  id: 3,
  userId: ACCOUNT.id,
  author: { id: ACCOUNT.id, username: ACCOUNT.username, avatarUrl: null },
  caption: 'Voyage',
  publishedAt: '2026-12-19T13:00:00.000Z',
  updatedAt: '2026-12-19T13:00:00.000Z',
  version: 1,
  media: {
    url: '/api/v1/posts/3/media',
    mimeType: 'image/webp',
    size: 10,
    width: 20,
    height: 30,
  },
};
const api = vi.fn<typeof fetch>();
function reply(data: unknown, status = 200) {
  api.mockResolvedValueOnce(jsonResponse(status, data));
}
function votes() {
  return screen.getAllByRole('group', { name: 'Votes de la publication' });
}
function button(name: RegExp) {
  return screen.getByRole('button', { name });
}
function setup(ids = [3]) {
  const client = new QueryClient();
  client.setQueryData(CURRENT_USER_KEY, ACCOUNT);
  const view = render(
    <QueryClientProvider client={client}>
      {ids.map((id, index) => (
        <PostVotes key={index} postId={id} detail />
      ))}
    </QueryClientProvider>,
  );
  return { client, view };
}
beforeEach(() => {
  api.mockReset();
  vi.stubGlobal('fetch', (url: string, options?: RequestInit) => {
    if (url === '/api/v1/auth/me')
      return Promise.resolve(jsonResponse(200, ACCOUNT));
    if (url === '/api/v1/posts?limit=20')
      return Promise.resolve(
        jsonResponse(200, { items: [post], nextCursor: null }),
      );
    if (url === '/api/v1/posts/3')
      return Promise.resolve(jsonResponse(200, { post }));
    if (
      url === '/api/v1/notifications/unread-count' ||
      url === '/api/v1/conversations/unread-count'
    )
      return Promise.resolve(jsonResponse(200, { unreadCount: 0 }));
    if (url.includes('/comments') || url.includes('/hashtags'))
      return Promise.resolve(
        jsonResponse(200, { items: [], nextCursor: null }),
      );
    return api(url, options);
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('should_allow_the_author_to_vote_then_replace_and_remove_across_views', async () => {
  reply(blank);
  renderApp('/');
  fireEvent.click(await screen.findByText('Afficher les votes'));
  const like = await screen.findByRole('button', {
    name: 'J’aime cette publication (0)',
  });
  expect(api.mock.calls[0]?.[0]).toBe(path);
  expect(api.mock.calls[0]?.[1]).toMatchObject({ method: 'GET' });
  reply(liked);
  fireEvent.click(like);
  expect(
    await screen.findByRole('button', { name: /J’aime cette publication \(6/ }),
  ).toHaveProperty('ariaPressed', 'true');
  fireEvent.click(screen.getByRole('link', { name: /Voir la publication/ }));
  await screen.findByText('Retour au fil');
  await screen.findByText('Voyage');

  expect(button(/J’aime cette publication/).textContent).toBe('6');
  expect(api).toHaveBeenCalledTimes(2);
  reply(disliked);
  fireEvent.click(button(/Je n’aime pas/));
  await screen.findByRole('button', {
    name: 'Je n’aime pas cette publication (2)',
  });
  fireEvent.click(screen.getByText('Retour au fil'));
  await screen.findByText('Accueil', { selector: 'h1' });
  await screen.findByText('Voyage');
  expect(button(/Je n’aime pas/)).toHaveProperty('ariaPressed', 'true');
  reply({ ...disliked, dislikeCount: 1, myReaction: null });
  fireEvent.click(button(/Je n’aime pas/));
  await waitFor(() =>
    expect(button(/Je n’aime pas/)).toHaveProperty('ariaPressed', 'false'),
  );
  expect(button(/J’aime cette publication/).textContent).toBe('5');
  expect(api.mock.calls.map(([, init]) => [init?.method, init?.body])).toEqual([
    ['GET', undefined],
    ['PUT', '{"reactionType":"like"}'],
    ['PUT', '{"reactionType":"dislike"}'],
    ['DELETE', undefined],
  ]);
});
it('should_share_one_read_and_lock_opposing_writes_across_mounted_views', async () => {
  reply(blank);
  setup([3, 3]);
  await waitFor(() =>
    expect(
      screen.getAllByRole('button', { name: /J’aime cette publication/ }),
    ).toHaveLength(2),
  );
  expect(api).toHaveBeenCalledOnce();
  let finish!: (response: Response) => void;
  api.mockReturnValueOnce(
    new Promise<Response>((resolve) => {
      finish = resolve;
    }),
  );
  const [first, second] = votes();
  if (!first || !second) throw new Error('Votes absents');
  const like = within(first).getByRole('button', {
    name: /J’aime cette publication/,
  });
  const opposite = within(second).getByRole('button', {
    name: /Je n’aime pas/,
  });
  fireEvent.click(like, { detail: 2 });
  expect(api).toHaveBeenCalledOnce();
  fireEvent.click(like);
  fireEvent.click(like);
  fireEvent.click(opposite);
  await waitFor(() => expect(opposite).toHaveProperty('disabled', true));
  expect(api).toHaveBeenCalledTimes(2);
  expect(like.textContent).toBe('0');
  finish(jsonResponse(200, liked));
  await waitFor(() => expect(opposite).toHaveProperty('disabled', false));
  for (const section of votes())
    expect(
      within(section).getByRole('button', { name: /J’aime cette publication/ }),
    ).toHaveProperty('ariaPressed', 'true');
});
it('should_scope_selection_to_the_viewer_and_the_post', async () => {
  reply(liked);
  reply(disliked);
  const { client } = setup([3, 4]);
  await screen.findByRole('button', {
    name: 'Je n’aime pas cette publication (2)',
  });
  expect(api.mock.calls[1]?.[0]).toBe('/api/v1/posts/4/reaction');
  reply({ ...liked, myReaction: null });
  reply({ ...disliked, myReaction: null });
  act(() => {
    client.setQueryData(CURRENT_USER_KEY, { ...ACCOUNT, id: 42 });
  });
  await waitFor(() =>
    expect(screen.getAllByRole('button', { pressed: false })).toHaveLength(4),
  );
  expect(api).toHaveBeenCalledTimes(4);
});
it('should_retry_read_failure_without_hiding_the_post_and_keep_confirmed_counts_on_errors', async () => {
  reply({}, 404);
  renderApp('/publications/3');
  await screen.findByText('Votes indisponibles.');
  expect(screen.getByText('Voyage')).toBeTruthy();
  reply(liked);
  fireEvent.click(screen.getByText('Réessayer les votes'));
  await screen.findByRole('button', { name: /J’aime cette publication/ });
  for (const [status, label] of [
    [403, 'Vote non autorisé.'],
    [500, 'Vote non confirmé. Réessayez.'],
    [404, 'Votes indisponibles pour cette publication.'],
  ] as const) {
    reply({}, status);
    fireEvent.click(button(/Je n’aime pas/));
    await screen.findByText(label);
    expect(button(/J’aime cette publication/)).toHaveProperty(
      'ariaPressed',
      'true',
    );
    expect(button(/J’aime cette publication/).textContent).toBe('6');
    expect(screen.getByText('Voyage')).toBeTruthy();
  }
});
it('should_ignore_late_acknowledgements_after_the_cache_is_cleared', async () => {
  reply(blank);
  const { client, view } = setup();
  let finish!: (response: Response) => void;
  api.mockReturnValueOnce(
    new Promise<Response>((resolve) => {
      finish = resolve;
    }),
  );
  fireEvent.click(
    await screen.findByRole('button', { name: /J’aime cette publication/ }),
  );
  await waitFor(() => expect(api).toHaveBeenCalledTimes(2));
  view.unmount();
  client.removeQueries({ queryKey: ['posts'] });
  client.setQueryData(['posts', 'reaction', ACCOUNT.id, 3], disliked);
  finish(jsonResponse(200, liked));
  await waitFor(() => expect(client.isMutating()).toBe(0));
  expect(client.getQueryData(['posts', 'reaction', ACCOUNT.id, 3])).toEqual(
    disliked,
  );
});
it('should_leave_a_confirmed_vote_intact_when_the_response_is_unreadable', async () => {
  reply(liked);
  setup();
  api.mockResolvedValueOnce(new Response('invalid'));
  fireEvent.click(
    await screen.findByRole('button', { name: /J’aime cette publication/ }),
  );
  await screen.findByText(/Vote non confirmé/);
  expect(button(/J’aime cette publication/).getAttribute('aria-pressed')).toBe(
    'true',
  );
});
it('should_limit_visible_reads_and_skip_queued_cards_when_leaving_a_long_feed', async () => {
  const signals: Array<(visible: boolean) => void> = [];
  const disconnect = vi.fn();
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(callback: (entries: { isIntersecting: boolean }[]) => void) {
        signals.push((visible) => callback([{ isIntersecting: visible }]));
      }
      observe() {}
      disconnect = disconnect;
    },
  );
  const client = new QueryClient();
  client.setQueryData(CURRENT_USER_KEY, ACCOUNT);
  const pending: Array<() => void> = [];
  api.mockImplementation(
    () =>
      new Promise<Response>((resolve) =>
        pending.push(() => resolve(jsonResponse(200, blank))),
      ),
  );
  const view = render(
    <QueryClientProvider client={client}>
      {Array.from({ length: 20 }, (value, i) => (
        <PostVotes postId={i + 1} key={i} />
      ))}
    </QueryClientProvider>,
  );
  expect(api).not.toHaveBeenCalled();
  act(() => signals.forEach((show) => show(true)));
  await waitFor(() => expect(api).toHaveBeenCalledTimes(3));
  act(() => signals[3]?.(false));
  pending.shift()?.();
  await waitFor(() => expect(api).toHaveBeenCalledTimes(4));
  expect(api.mock.calls[3]?.[0]).toBe('/api/v1/posts/5/reaction');
  view.unmount();
  expect(disconnect).toHaveBeenCalledTimes(20);
  await act(async () => {
    for (const resolve of pending) resolve();
  });
  expect(api).toHaveBeenCalledTimes(4);
});
