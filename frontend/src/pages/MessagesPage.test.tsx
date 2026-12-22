import { afterEach, beforeEach, it, expect, vi } from 'vitest';
import {
  act,
  cleanup,
  fireEvent,
  screen,
  waitFor,
} from '@testing-library/react';
import { renderApp, jsonResponse, ACCOUNT } from './auth-test-utils';

const api = vi.fn<typeof fetch>();
const list = '/api/v1/conversations?limit=20';
const thread = '/api/v1/conversations/1/messages?limit=20';
const first = { conversationId: 1, username: 'Alice', unreadCount: 2 };
const second = { conversationId: 2, username: 'Bob', unreadCount: 0 };
const msg = {
  messageId: 3,
  sentAt: '2026-12-19T13:00:00.000Z',
  body: 'Salut 🌍',
  mine: false,
  unavailable: false,
};
let viewer: number | null;
beforeEach(() => {
  viewer = 1;
  api.mockReset();
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (url === '/api/v1/auth/me')
      return viewer
        ? jsonResponse(200, { ...ACCOUNT, id: viewer })
        : jsonResponse(401, {});
    if (
      url === '/api/v1/notifications/unread-count' ||
      url === '/api/v1/conversations/unread-count'
    )
      return jsonResponse(200, { unreadCount: 0 });
    if (url === '/api/v1/auth/logout') {
      viewer = null;
      return new Response(null, { status: 204 });
    }
    return api(url, init);
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
function page(items: unknown[], nextCursor: string | null = null) {
  api.mockResolvedValueOnce(jsonResponse(200, { items, nextCursor }));
}
async function click(name: string | RegExp) {
  fireEvent.click(await screen.findByRole('button', { name }));
}
it('should_show_empty_and_error_states_when_loading_conversations', async () => {
  api.mockResolvedValueOnce(jsonResponse(500, {}));
  page([]);
  renderApp('/messages');
  await click('Réessayer');
  await screen.findByText('Aucune conversation privée.');
  expect(api.mock.calls[0]?.[0]).toBe(list);
  expect(screen.queryByRole('button', { name: 'Envoyer' })).toBeNull();
});
it('should_page_both_lists_without_marking_read_when_opened', async () => {
  page([first], 'a%7C');
  page([second]);
  renderApp('/messages');
  await click('Voir plus de conversations');
  await screen.findByText('Bob');
  expect(api.mock.calls[1]?.[0]).toBe(list + '&cursor=a%257C');
  page([msg, { ...msg, messageId: 2, body: null, unavailable: true }], 'b|x');
  await click(/Alice/);
  await screen.findByText('Salut 🌍');
  await screen.findByText('Message indisponible');
  page([{ ...msg, messageId: 1, body: 'Avant', mine: true }]);
  await click('Messages précédents');
  await screen.findByText('Avant');
  expect(api.mock.calls[2]?.[0]).toBe(thread);
  expect(api.mock.calls[3]?.[0]).toBe(thread + '&cursor=b%7Cx');
  expect(api.mock.calls.every(([, init]) => init?.method === 'GET')).toBe(true);
  expect(screen.getByText('2')).toBeTruthy();
  expect(
    screen
      .getByText('Avant')
      .compareDocumentPosition(screen.getByText('Salut 🌍')) &
      Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
});
it('should_hide_previous_messages_when_paging_is_denied', async () => {
  page([first]);
  page([msg], 'a');
  renderApp('/messages');
  await click(/Alice/);
  await screen.findByText('Salut 🌍');
  api.mockResolvedValueOnce(jsonResponse(404, {}));
  page([]);
  await click('Messages précédents');
  await waitFor(() => expect(screen.queryByText('Salut 🌍')).toBeNull());
  expect(screen.queryByText('Alice')).toBeNull();
});
it('should_retry_history_when_the_first_page_fails', async () => {
  page([first]);
  api.mockResolvedValueOnce(jsonResponse(500, {}));
  page([]);
  renderApp('/messages');
  await click(/Alice/);
  await screen.findByText('Conversation indisponible.');
  await click('Réessayer');
  await screen.findByText('Aucun message dans cette conversation.');
  expect(api.mock.calls.map(([url]) => url)).toEqual([list, thread, thread]);
});
it('should_not_reopen_a_denied_conversation_from_a_stale_list', async () => {
  page([first, second]);
  api.mockResolvedValueOnce(jsonResponse(404, {}));
  page([first, second]);
  page([msg]);
  renderApp('/messages');
  await click(/Alice/);
  await screen.findByText('Conversation indisponible.');
  expect(screen.queryByText('Alice')).toBeNull();
  expect(screen.getByText('Bob')).toBeTruthy();
  expect(api).toHaveBeenCalledTimes(2);
});
it('should_send_only_once_when_double_clicked_and_keep_the_badge', async () => {
  page([first]);
  page([msg]);
  renderApp('/messages');
  await click(/Alice/);
  const field = await screen.findByLabelText('Message');
  fireEvent.change(field, { target: { value: '  Bonjour 🌍  ' } });
  const sent = {
    id: 4,
    conversationId: 1,
    authorId: 1,
    body: 'Bonjour 🌍',
    sentAt: '2026-12-20T13:00:00.000Z',
    attachment: null,
  };
  api.mockResolvedValueOnce(jsonResponse(201, sent));
  const button = screen.getByRole('button', { name: 'Envoyer' });
  fireEvent.click(button);
  fireEvent.click(button);
  await screen.findByText('Bonjour 🌍');
  expect(api).toHaveBeenCalledTimes(3);
  expect(api.mock.calls[2]).toMatchObject([
    '/api/v1/conversations/1/messages',
    {
      method: 'POST',
      body: '{"body":"Bonjour 🌍"}',
      headers: { 'X-CSRF-Protection': '1' },
    },
  ]);
  expect(field).toHaveProperty('value', '');
  expect(screen.getByText('2')).toBeTruthy();
});
it('should_preserve_text_without_replay_when_response_is_lost', async () => {
  page([first]);
  page([]);
  renderApp('/messages');
  await click(/Alice/);
  const field = await screen.findByLabelText('Message');
  fireEvent.change(field, { target: { value: '   ' } });
  await click('Envoyer');
  await screen.findByText(/5 000/);
  expect(api).toHaveBeenCalledTimes(2);
  fireEvent.change(field, { target: { value: 'Brouillon' } });
  api.mockRejectedValueOnce(new Error('offline'));
  await click('Envoyer');
  await screen.findByText(/Envoi non confirmé/);
  expect(field).toHaveProperty('value', 'Brouillon');
  expect(api).toHaveBeenCalledTimes(3);
});
it('should_mark_only_the_visible_bound_when_explicitly_requested', async () => {
  page([first]);
  page([{ ...msg, messageId: 4, body: null, unavailable: true }, msg]);
  renderApp('/messages');
  await click(/Alice/);
  await screen.findByText('Salut 🌍');
  expect(api).toHaveBeenCalledTimes(2);
  api.mockResolvedValueOnce(new Response(null, { status: 204 }));
  page([{ ...first, unreadCount: 1 }]);
  const button = screen.getByRole('button', { name: 'Marquer comme lu' });
  fireEvent.click(button);
  fireEvent.click(button);
  await screen.findByText('1');
  expect(api.mock.calls[2]).toMatchObject([
    '/api/v1/conversations/1/read',
    { method: 'POST', body: '{"lastMessageId":3}' },
  ]);
  expect(api).toHaveBeenCalledTimes(4);
});
it('should_clear_private_history_when_access_is_lost_during_send', async () => {
  page([first]);
  page([msg]);
  renderApp('/messages');
  await click(/Alice/);
  fireEvent.change(await screen.findByLabelText('Message'), {
    target: { value: 'test' },
  });
  api.mockResolvedValueOnce(
    jsonResponse(404, { code: 'USER_NOT_FOUND', message: 'Compte inexistant' }),
  );
  await click('Envoyer');
  await waitFor(() => expect(screen.queryByText('Salut 🌍')).toBeNull());
  expect(screen.queryByText('Alice')).toBeNull();
});
it('should_check_the_acknowledgement_before_clearing_a_draft', async () => {
  page([first]);
  page([msg]);
  renderApp('/messages');
  await click(/Alice/);
  const field = await screen.findByLabelText('Message');
  fireEvent.change(field, { target: { value: 'Brouillon' } });
  api.mockResolvedValueOnce(
    jsonResponse(201, {
      id: 5,
      conversationId: 2,
      authorId: 1,
      body: 'Brouillon',
      sentAt: msg.sentAt,
      attachment: null,
    }),
  );
  const send = screen.getByRole('button', { name: 'Envoyer' });
  fireEvent.click(send, { detail: 2 });
  expect(api).toHaveBeenCalledTimes(2);
  await click('Envoyer');
  await screen.findByText(/Envoi non confirmé/);
  expect(field).toHaveProperty('value', 'Brouillon');
  expect(screen.getAllByRole('listitem')).toHaveLength(1);
});
it('should_not_clear_the_count_when_a_read_is_not_confirmed', async () => {
  page([first]);
  page([msg]);
  renderApp('/messages');
  await click(/Alice/);
  const button = await screen.findByRole('button', {
    name: 'Marquer comme lu',
  });
  fireEvent.click(button, { detail: 2 });
  expect(api).toHaveBeenCalledTimes(2);
  api.mockResolvedValueOnce(jsonResponse(200, {}));
  fireEvent.click(button);
  await screen.findByText(/Lecture non confirmée/);
  expect(screen.getByText('2')).toBeTruthy();
  api.mockResolvedValueOnce(
    jsonResponse(404, {
      code: 'MESSAGE_NOT_FOUND',
      message: 'Message indisponible',
    }),
  );
  page([]);
  fireEvent.click(button);
  await screen.findByText('Aucun message dans cette conversation.');
  expect(screen.getByText('2')).toBeTruthy();
  expect(screen.queryByText('Marquer comme lu')).toBeNull();
});
it('should_keep_older_pages_when_a_send_is_confirmed', async () => {
  page([first]);
  page([msg], 'a');
  page([{ ...msg, messageId: 1, body: 'Ancien' }]);
  renderApp('/messages');
  await click(/Alice/);
  await click('Messages précédents');
  await screen.findByText('Ancien');
  const field = screen.getByLabelText('Message');
  fireEvent.change(field, { target: { value: 'Réponse' } });
  let resolve!: (r: Response) => void;
  api.mockReturnValueOnce(
    new Promise<Response>((done) => {
      resolve = done;
    }),
  );
  await click('Envoyer');
  await screen.findByText('Envoi…');
  resolve(
    jsonResponse(201, {
      id: 4,
      conversationId: 1,
      authorId: 1,
      body: 'Réponse',
      sentAt: msg.sentAt,
      attachment: null,
    }),
  );
  await screen.findByText('Réponse');
  expect(screen.getByText('Ancien')).toBeTruthy();
  expect(field).toHaveProperty('value', '');
});
it('should_clear_private_view_when_account_changes', async () => {
  page([first]);
  page([msg]);
  const router = renderApp('/messages');
  await click(/Alice/);
  await screen.findByText('Salut 🌍');
  await click('Se déconnecter');
  await screen.findByRole('heading', { name: '2stagram' });
  viewer = 3;
  page([]);
  await act(async () => {
    await router.navigate(-1);
  });
  await screen.findByText('Aucune conversation privée.');
  expect(screen.queryByText('Salut 🌍')).toBeNull();
  expect(screen.queryByText('Alice')).toBeNull();
});
