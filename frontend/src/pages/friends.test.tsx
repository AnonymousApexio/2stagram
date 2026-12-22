import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { FriendsPage } from './FriendsPage';
import { MemberSearchPage } from './MemberSearchPage';

const member = { id: 7, username: 'Alice', avatarUrl: null };
const date = '2026-12-19T13:00:00.000Z';
const incoming = {
  userId: 7,
  username: 'Alice',
  avatarUrl: null,
  requestedAt: date,
};
const pending = { recipientId: 7, status: 'pending', requestedAt: date };
const accepted = { friendId: 7, status: 'accepted' };
const api = vi.fn<typeof fetch>();
const read = vi.fn<(path: string, query: URLSearchParams) => Response>();
const write = vi.fn<() => Response | Promise<Response>>();
function response(
  body: unknown,
  status = 200,
  headers?: Record<string, string>,
) {
  return new Response(status === 204 ? null : JSON.stringify(body), {
    status,
    headers,
  });
}
function page(items: unknown[] = [], nextCursor: string | null = null) {
  return response({ items, nextCursor });
}
function failure(status: number, code: string) {
  return response({ code }, status);
}
beforeEach(() => {
  read
    .mockReset()
    .mockImplementation((path) => page(path === '/users' ? [member] : []));
  write.mockReset().mockImplementation(() => response(null, 204));
  api.mockReset().mockImplementation(async (url, init) => {
    const path = new URL(String(url), 'http://localhost');
    if (init?.method !== 'GET') return write();
    return read(path.pathname.slice('/api/v1'.length), path.searchParams);
  });
  vi.stubGlobal('fetch', api);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
function mount(search = false) {
  const client = new QueryClient();
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[search ? '/membres?q=Al' : '/amis']}>
        {search ? <MemberSearchPage /> : <FriendsPage />}
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return client;
}
function writes() {
  return api.mock.calls.filter(([, init]) => init?.method !== 'GET');
}
async function click(name: string) {
  fireEvent.click(await screen.findByRole('button', { name }));
}
function populate(kind: string) {
  read.mockImplementation((path, params) => {
    if (write.mock.calls.length) return page();
    if (params.get('type') === kind) return page([incoming]);
    return page(path === kind ? [member] : []);
  });
}

it('should_show_four_empty_lists_when_no_relationships_exist', async () => {
  mount();
  for (const text of [
    'Aucune demande reçue.',
    'Aucune demande envoyée.',
    'Vous n’avez pas encore d’amis.',
    'Vous n’avez bloqué personne.',
  ])
    await screen.findByText(text);
  expect(read).toHaveBeenCalledTimes(4);
  expect(
    read.mock.calls.every(([, query]) => query.get('limit') === '20'),
  ).toBe(true);
  expect(
    screen
      .getByRole('link', { name: 'Rechercher un membre' })
      .getAttribute('href'),
  ).toBe('/membres');
});
it.each(['/friends', '/blocks', 'incoming', 'outgoing'])(
  'should_retry_and_page_independently_when_list_is_%s',
  async (kind) => {
    let index = 0;
    const cursor = 'a%7C|3';
    const request = kind === 'incoming' || kind === 'outgoing';
    read.mockImplementation((path, params) => {
      if ((params.get('type') ?? path) !== kind) return page();
      index++;
      if (index === 1 || index === 3) return failure(503, 'UNAVAILABLE');
      const first = request ? incoming : member;
      if (!params.has('cursor')) return page([first], cursor);
      return page([
        first,
        {
          ...first,
          ...(request ? { userId: 9 } : { id: 9 }),
          username: 'Bruno',
        },
      ]);
    });
    mount();
    await click('Réessayer');
    await screen.findByText('Alice');
    await click('Voir plus');
    await screen.findByText(/charger la suite/);
    expect(screen.getByText('Alice')).toBeTruthy();
    await click('Réessayer');
    await screen.findByText('Bruno');
    expect(screen.getAllByText('Alice')).toHaveLength(1);
    expect(read.mock.calls.at(-1)?.[1].get('cursor')).toBe(cursor);
    expect(screen.queryByText('Voir plus')).toBeNull();
  },
);
it.each([
  ['incoming', 'Accepter', 'POST', '/friends/requests/7/accept'],
  ['incoming', 'Refuser', 'POST', '/friends/requests/7/decline'],
  ['outgoing', 'Annuler la demande', 'DELETE', '/friends/requests/7'],
  ['/blocks', 'Débloquer', 'DELETE', '/blocks/7'],
  ['/friends', 'Retirer', 'DELETE', '/friends/7'],
])('should_update_%s_when_choosing_%s', async (kind, label, method, path) => {
  populate(kind);
  mount();
  await screen.findByText('Alice');
  if (kind === '/blocks')
    expect(screen.queryByRole('link', { name: 'Alice' })).toBeNull();
  else
    expect(
      screen.getByRole('link', { name: 'Alice' }).getAttribute('href'),
    ).toBe('/profil/Alice');
  if (label === 'Accepter') write.mockReturnValueOnce(response(accepted));
  await click(label);
  if (label === 'Retirer') {
    await click('Annuler');
    expect(write).not.toHaveBeenCalled();
    await click(label);
    await click('Confirmer');
  }
  await waitFor(() => expect(screen.queryByText('Alice')).toBeNull());
  expect(writes()).toHaveLength(1);
  expect(writes()[0]?.[0]).toBe('/api/v1' + path);
  expect(writes()[0]?.[1]).toMatchObject({
    method,
    headers: { 'X-CSRF-Protection': '1' },
  });
  expect(writes()[0]?.[1]?.body).toBeUndefined();
});
it('should_reload_when_request_was_already_processed', async () => {
  populate('incoming');
  write.mockReturnValueOnce(failure(404, 'FRIEND_REQUEST_NOT_FOUND'));
  mount();
  await click('Refuser');
  await screen.findByText('Aucune demande reçue.');
  expect(screen.queryByText('Alice')).toBeNull();
});
it('should_send_once_on_double_click_then_allow_cancellation', async () => {
  let finish!: (value: Response) => void;
  write.mockReturnValueOnce(
    new Promise<Response>((resolve) => {
      finish = resolve;
    }),
  );
  mount(true);
  const button = await screen.findByRole('button', { name: 'Ajouter en ami' });
  fireEvent.click(button);
  fireEvent.click(button);
  await waitFor(() => expect(button).toHaveProperty('disabled', true));
  expect(writes()).toHaveLength(1);
  expect(writes()[0]?.[0]).toBe('/api/v1/friends/requests');
  expect(writes()[0]?.[1]?.body).toBe('{"recipientId":7}');
  finish(response(pending, 201));
  await screen.findByText('Demande envoyée.');
  fireEvent.click(screen.getByText('Annuler la demande'), { detail: 2 });
  expect(write).toHaveBeenCalledOnce();
  await click('Annuler la demande');
  await screen.findByRole('button', { name: 'Ajouter en ami' });
  expect(writes()[1]?.[1]?.method).toBe('DELETE');
});
it('should_offer_acceptance_only_when_incoming_request_is_verified_on_later_page', async () => {
  write
    .mockReturnValueOnce(failure(409, 'RELATION_ALREADY_EXISTS'))
    .mockReturnValueOnce(response(accepted));
  read.mockImplementation((path, params) => {
    if (path === '/users') return page([member]);
    if (path !== '/friends/requests' || params.get('type') !== 'incoming')
      return page();
    return params.get('cursor') === '2|7'
      ? page([incoming])
      : page([{ ...incoming, userId: 12 }], '2|7');
  });
  mount(true);
  await click('Ajouter en ami');
  await screen.findByText(/déjà envoyé une demande/);
  expect(write).toHaveBeenCalledOnce();
  await click('Accepter');
  await screen.findByText('Vous êtes amis.');
  expect(writes()[1]?.[0]).toBe('/api/v1/friends/requests/7/accept');
});
it('should_not_offer_acceptance_when_conflict_is_not_an_incoming_request', async () => {
  write.mockReturnValueOnce(failure(409, 'RELATION_ALREADY_EXISTS'));
  mount(true);
  await click('Ajouter en ami');
  await screen.findByText(/Relation déjà existante/);
  expect(screen.queryByText('Accepter')).toBeNull();
  expect(write).toHaveBeenCalledOnce();
});
it('should_keep_blocking_opaque_when_user_not_found', async () => {
  write.mockReturnValueOnce(failure(404, 'USER_NOT_FOUND'));
  mount(true);
  await click('Ajouter en ami');
  await screen.findByText('Compte inexistant');
  expect(screen.queryByText('Accepter')).toBeNull();
});
it('should_allow_manual_retry_after_rate_limit', async () => {
  write
    .mockReturnValueOnce(
      response({ code: 'RATE_LIMITED' }, 429, { 'Retry-After': '1' }),
    )
    .mockReturnValueOnce(response(pending, 201));
  mount(true);
  await click('Ajouter en ami');
  await screen.findByText(/Trop de demandes/);
  const button = screen.getByRole('button', { name: 'Ajouter en ami' });
  expect(button).toHaveProperty('disabled', true);
  await waitFor(() => expect(button).toHaveProperty('disabled', false), {
    timeout: 2500,
  });
  expect(write).toHaveBeenCalledOnce();
  await click('Ajouter en ami');
  await screen.findByText('Demande envoyée.');
});
it('should_drop_cached_media_even_when_search_reload_fails_after_blocking', async () => {
  read
    .mockReturnValueOnce(page([member]))
    .mockReturnValueOnce(failure(503, 'OFFLINE'));
  const client = mount(true);
  const keys = [
    ['posts', 'feed'],
    ['posts', 'detail', 3],
    ['profile', 'alice', 1],
    ['members', 'Other'],
    ['notifications', 1, 'list'],
    ['notifications', 1, 'unread-count'],
    ['relations', 'friends'],
  ];
  for (const key of keys) client.setQueryData(key, { privateMedia: true });
  await click('Bloquer');
  fireEvent.click(screen.getByText('Confirmer'), { detail: 2 });
  expect(write).not.toHaveBeenCalled();
  await click('Confirmer');
  await screen.findByText('Recherche indisponible.');
  expect(screen.queryByText('Alice')).toBeNull();
  expect(writes()[0]?.[0]).toBe('/api/v1/blocks/7');
  expect(writes()[0]?.[1]?.method).toBe('POST');
  for (const key of keys) expect(client.getQueryData(key)).toBeUndefined();
  expect(client.getQueryState(['relations', 'friends'])?.isInvalidated).toBe(
    true,
  );
});
it('should_keep_cancellation_available_when_the_first_attempt_fails', async () => {
  write
    .mockReturnValueOnce(response(pending, 201))
    .mockReturnValueOnce(failure(503, 'UNAVAILABLE'));
  mount(true);
  await click('Ajouter en ami');
  await click('Annuler la demande');
  await screen.findByText(/Action impossible/);
  await click('Annuler la demande');
  await screen.findByText('Ajouter en ami');
  expect(writes().map(([, init]) => init?.method)).toEqual([
    'POST',
    'DELETE',
    'DELETE',
  ]);
});
it('should_stop_verification_when_cursor_repeats', async () => {
  read
    .mockReturnValueOnce(page([member]))
    .mockImplementation(() => page([], 'same'));
  write.mockReturnValueOnce(failure(409, 'RELATION_ALREADY_EXISTS'));
  mount(true);
  await click('Ajouter en ami');
  await screen.findByText(/Relation déjà existante/);
  expect(read).toHaveBeenCalledTimes(3);
  expect(screen.queryByText('Accepter')).toBeNull();
});
it('should_not_invent_delay_when_server_omits_retry_after', async () => {
  write
    .mockReturnValueOnce(failure(429, 'RATE_LIMITED'))
    .mockReturnValueOnce(response(pending, 201));
  mount(true);
  await click('Ajouter en ami');
  await screen.findByText(/Trop de demandes/);
  expect(write).toHaveBeenCalledOnce();
  await click('Ajouter en ami');
  await screen.findByText('Demande envoyée.');
});
it('should_not_offer_acceptance_when_verification_fails', async () => {
  read
    .mockReturnValueOnce(page([member]))
    .mockReturnValueOnce(failure(503, 'UNAVAILABLE'));
  write.mockReturnValueOnce(failure(409, 'RELATION_ALREADY_EXISTS'));
  mount(true);
  await click('Ajouter en ami');
  await screen.findByText(/Action impossible/);
  expect(screen.queryByText('Accepter')).toBeNull();
  expect(write).toHaveBeenCalledOnce();
});
it('should_keep_actions_when_block_fails', async () => {
  populate('/friends');
  write.mockReturnValueOnce(failure(503, 'UNAVAILABLE'));
  mount();
  await click('Bloquer');
  await click('Confirmer');
  await screen.findByText(/Action impossible/);
  expect(
    within(screen.getByRole('group', { name: 'Actions pour Alice' })).getByText(
      'Retirer',
    ),
  ).toBeTruthy();
});
it('should_drop_media_after_blocking_from_the_list_and_ignore_double_clicks', async () => {
  populate('/friends');
  const client = mount();
  const keys = [
    ['posts', 'feed'],
    ['posts', 'detail', 3],
    ['profile', 'alice', 1],
    ['members', 'A'],
  ];
  for (const key of keys) client.setQueryData(key, { privateMedia: true });
  const block = await screen.findByText('Bloquer');
  fireEvent.click(block, { detail: 2 });
  expect(screen.queryByText('Confirmer')).toBeNull();
  await click('Bloquer');
  const confirm = screen.getByText('Confirmer');
  fireEvent.click(confirm, { detail: 2 });
  expect(write).not.toHaveBeenCalled();
  fireEvent.click(confirm);
  await screen.findByText('Vous n’avez pas encore d’amis.');
  expect(writes()).toHaveLength(1);
  expect(writes()[0]?.[0]).toBe('/api/v1/blocks/7');
  for (const key of keys) expect(client.getQueryData(key)).toBeUndefined();
});
it('should_handle_an_unreadable_confirmation_without_claiming_success', async () => {
  populate('incoming');
  write.mockReturnValueOnce(new Response('invalid'));
  mount();
  await click('Accepter');
  await screen.findByText(/Action impossible/);
  expect(screen.getByText('Alice')).toBeTruthy();
});
it('should_keep_a_missing_user_opaque_in_lists', async () => {
  read.mockImplementation((path) => page(path === '/friends' ? [member] : []));
  write.mockReturnValueOnce(failure(404, 'USER_NOT_FOUND'));
  mount();
  await click('Bloquer');
  await click('Confirmer');
  await screen.findByText('Compte inexistant');
});
