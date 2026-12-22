import { afterEach, beforeEach, it, expect, vi } from 'vitest';
import {
  act,
  cleanup,
  fireEvent,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { renderApp, jsonResponse, ACCOUNT } from './auth-test-utils';

const at = '2026-12-19T13:00:00.000Z';
const member = (userId: number, username: string | null) => ({
  userId,
  username,
  addedAt: at,
});
const alice = member(2, 'Alice'),
  bob = member(3, 'Bob'),
  me = member(7, 'Python');
const group = {
  id: 1,
  conversationId: 1,
  createdById: 7,
  name: 'Projet',
  username: 'Projet',
  isGroup: true,
  unreadCount: 2,
  members: [me, alice, bob],
  lastMessage: null,
};
const direct = {
  ...group,
  name: null,
  isGroup: false,
  members: [me, alice],
  username: 'Alice',
};
const sent = {
  messageId: 10,
  sentAt: at,
  body: 'Privé',
  mine: true,
  author: { id: 7, username: 'Python' },
  unavailable: false,
  isDeleted: false,
  isMasked: false,
  attachment: null,
};
const received = {
  ...sent,
  body: 'Bonjour',
  messageId: 11,
  mine: false,
  author: { id: 2, username: 'Alice' },
};
const masked = {
  ...received,
  body: null,
  author: null,
  unavailable: true,
  isMasked: true,
};
const list = '/api/v1/conversations';
const path = list + '/1';
const page = (items: unknown[], nextCursor: string | null = null) =>
  jsonResponse(200, { items, nextCursor });
const api = vi.fn<typeof fetch>();
const writes = vi.fn<() => Response | Promise<Response>>();
const conversations = vi.fn<() => Response>();
const history = vi.fn<() => Response>();
const search = vi.fn<() => Response>();
const contacts = [
  { id: 2, username: 'Alice', avatarUrl: null },
  { id: 3, username: 'Bob', avatarUrl: null },
  { id: 4, username: 'Léa', avatarUrl: null },
];
function reject(code: string, status = 403) {
  writes.mockReturnValueOnce(
    jsonResponse(status, { code, message: 'Détail confidentiel' }),
  );
}
function mutations() {
  return api.mock.calls.filter(([, init]) => init?.method !== 'GET');
}
beforeEach(() => {
  vi.stubGlobal(
    'confirm',
    vi.fn(() => true),
  );
  conversations.mockReset().mockImplementation(() => page([group]));
  history.mockReset().mockImplementation(() => page([received, sent]));
  search.mockReset().mockImplementation(() => page(contacts));
  writes
    .mockReset()
    .mockImplementation(() => new Response(null, { status: 204 }));
  api.mockReset().mockImplementation(async (url, init) => {
    if (url === '/api/v1/auth/me') return jsonResponse(200, ACCOUNT);
    if (
      url === '/api/v1/notifications/unread-count' ||
      url === '/api/v1/conversations/unread-count'
    )
      return jsonResponse(200, { unreadCount: 0 });
    if (init?.method !== 'GET') return writes();
    if (String(url).startsWith('/api/v1/users?')) return search();
    if (String(url).includes('/messages?')) return history();
    if (String(url).startsWith(list + '?')) return conversations();
    return jsonResponse(404, {});
  });
  vi.stubGlobal('fetch', api);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
async function click(name: string | RegExp) {
  fireEvent.click(await screen.findByRole('button', { name }));
}
async function twice(name: string) {
  const button = await screen.findByRole('button', { name });
  fireEvent.click(button);
  fireEvent.click(button);
}
function fill(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}
async function find() {
  fill('Début du pseudo', 'Al');
  await click('Rechercher');
}
async function open() {
  const router = renderApp('/messages');
  await click(/Projet/);
  await screen.findByText('Privé');
  return router;
}
function check(index: number, method: string, url: string, body?: object) {
  const [target, options] = mutations().at(index) ?? [];
  expect(target).toBe(url);
  expect(options?.method).toBe(method);
  expect(options?.headers).toMatchObject({ 'X-CSRF-Protection': '1' });
  expect(
    options?.body ? JSON.parse(String(options.body)) : undefined,
  ).toStrictEqual(body);
}

it.each([200, 201])(
  'should_open_a_single_private_thread_when_server_returns_%s',
  async (status) => {
    conversations
      .mockReturnValueOnce(page([]))
      .mockImplementation(() => page([direct]));
    writes.mockReturnValueOnce(
      jsonResponse(status, {
        id: 1,
        name: null,
        isGroup: false,
        createdAt: at,
      }),
    );
    const router = renderApp('/messages');
    await click('Nouvelle conversation');
    await find();
    await twice('Écrire à Alice');
    await screen.findByText('Privé');
    expect(router.state.location.search).toBe('?conversation=1');
    expect(writes).toHaveBeenCalledOnce();
    check(0, 'POST', list, { recipientId: 2 });
    expect(screen.queryByText('Gérer le groupe')).toBeNull();
  },
);
it('should_page_results_and_keep_selection_when_creating_a_group', async () => {
  conversations.mockReturnValueOnce(page([]));
  search
    .mockReturnValueOnce(page([contacts[0]], 'opaque|2'))
    .mockReturnValueOnce(page([contacts[1]]));
  writes.mockReturnValueOnce(
    jsonResponse(201, { id: 1, name: 'Projet', isGroup: true, createdAt: at }),
  );
  renderApp('/messages');
  await click('Nouveau groupe');
  fill('Nom du groupe', '  ');
  await click('Créer le groupe');
  await screen.findByText(/100 caractères/);
  await find();
  await click('Sélectionner Alice');
  await click('Voir plus');
  await click('Sélectionner Bob');
  expect(
    api.mock.calls.some(([url]) => String(url).includes('cursor=opaque%7C2')),
  ).toBe(true);
  fill('Nom du groupe', 'é'.repeat(101));
  await click('Créer le groupe');
  expect(writes).not.toHaveBeenCalled();
  fill('Nom du groupe', '  Projet  ');
  await twice('Créer le groupe');
  await screen.findByRole('heading', { name: 'Projet' });
  check(0, 'POST', list, { name: 'Projet', memberIds: [2, 3] });
  expect(writes).toHaveBeenCalledOnce();
});
it('should_allow_members_to_invite_but_hide_owner_actions', async () => {
  conversations.mockImplementation(() => page([{ ...group, createdById: 2 }]));
  await open();
  await click('Gérer le groupe');
  expect(screen.queryByText('Modifier le nom')).toBeNull();
  expect(screen.queryByText('Retirer du groupe')).toBeNull();
  await click('Ajouter un membre');
  await find();
  reject('USER_CANNOT_BE_ADDED');
  await twice('Ajouter Léa');
  await screen.findByText('Cette personne ne peut pas être ajoutée.');
  expect(screen.queryByText(/Détail confidentiel/)).toBeNull();
  check(0, 'POST', path + '/members', { userId: 4 });
  expect(writes).toHaveBeenCalledOnce();
});
it('should_refresh_members_and_name_when_creator_manages_the_group', async () => {
  await open();
  await click('Gérer le groupe');
  await click('Modifier le nom');
  fill('Nom du groupe', 'é'.repeat(101));
  await click('Enregistrer');
  await screen.findByText(/100 caractères/);
  expect(writes).not.toHaveBeenCalled();
  const name = '🌍'.repeat(100);
  fill('Nom du groupe', name);
  writes.mockReturnValueOnce(jsonResponse(200, { id: 1, name, updatedAt: at }));
  const renamed = { ...group, name, username: name };
  conversations.mockImplementation(() => page([renamed]));
  await twice('Enregistrer');
  await screen.findByRole('heading', { name });
  check(0, 'PATCH', path, { name });
  await click('Ajouter un membre');
  await find();
  writes.mockReturnValueOnce(
    jsonResponse(201, { conversationId: 1, userId: 4, addedAt: at }),
  );
  conversations.mockImplementation(() =>
    page([{ ...renamed, members: [...group.members, member(4, 'Léa')] }]),
  );
  await click('Ajouter Léa');
  const row = await screen.findByRole('group', { name: 'Membre Léa' });
  expect(
    within(screen.getByRole('group', { name: 'Membre Python' })).queryByText(
      'Retirer du groupe',
    ),
  ).toBeNull();
  fireEvent.click(within(row).getByText('Retirer du groupe'));
  conversations.mockImplementation(() => page([renamed]));
  await twice('Confirmer le retrait');
  await waitFor(() =>
    expect(screen.queryByRole('group', { name: 'Membre Léa' })).toBeNull(),
  );
  check(1, 'POST', path + '/members', { userId: 4 });
  check(2, 'DELETE', path + '/members/4');
  expect(writes).toHaveBeenCalledTimes(3);
});
it('should_close_and_clear_history_when_departure_is_confirmed', async () => {
  const router = await open();
  conversations.mockImplementation(() => page([]));
  await twice('Quitter le groupe');
  await waitFor(() => expect(screen.queryByText('Privé')).toBeNull());
  expect(screen.queryByLabelText('Message')).toBeNull();
  expect(router.state.location.search).toBe('');
  check(0, 'DELETE', path + '/members/me');
  expect(writes).toHaveBeenCalledOnce();
});
it('should_drop_access_when_membership_is_revoked', async () => {
  await open();
  reject('CONVERSATION_NOT_FOUND', 404);
  await click('Quitter le groupe');
  await waitFor(() => expect(screen.queryByText('Privé')).toBeNull());
  expect(screen.queryByLabelText('Message')).toBeNull();
});
it('should_not_expose_masked_authors_or_actions_in_a_group', async () => {
  history.mockImplementation(() =>
    page([
      masked,
      { ...masked, messageId: 8, isMasked: false, isDeleted: true },
    ]),
  );
  conversations.mockImplementation(() =>
    page([{ ...group, members: [me, member(2, null), bob] }]),
  );
  renderApp('/messages');
  await click(/Projet/);
  await screen.findByText('Message supprimé');
  await screen.findByText('Message indisponible');
  expect(screen.queryByText('Alice')).toBeNull();
  expect(screen.queryByText('Supprimer')).toBeNull();
  expect(screen.queryByText('Lu')).toBeNull();
  expect(screen.queryByText('Marquer comme lu')).toBeNull();
});
it('should_delete_only_own_messages_and_keep_a_placeholder', async () => {
  await open();
  expect(screen.getAllByText('Supprimer')).toHaveLength(1);
  await click('Supprimer');
  history.mockImplementation(() =>
    page([
      received,
      { ...sent, body: null, author: null, unavailable: true, isDeleted: true },
    ]),
  );
  await twice('Confirmer la suppression');
  await screen.findByText('Message supprimé');
  expect(screen.queryByText('Privé')).toBeNull();
  expect(screen.getByText('Bonjour')).toBeTruthy();
  check(0, 'DELETE', path + '/messages/10');
  expect(writes).toHaveBeenCalledOnce();
});
it('should_hide_creator_controls_after_a_stale_permission_is_denied', async () => {
  await open();
  await click('Gérer le groupe');
  await click('Modifier le nom');
  fill('Nom du groupe', 'Test');
  reject('CREATOR_ONLY');
  conversations.mockImplementation(() => page([{ ...group, createdById: 2 }]));
  await click('Enregistrer');
  await waitFor(() => expect(screen.queryByText('Modifier le nom')).toBeNull());
  expect(screen.queryByLabelText('Nom du groupe')).toBeNull();
  expect(screen.queryByText('Retirer du groupe')).toBeNull();
});

it('should_ignore_a_late_creation_refresh_after_navigation', async () => {
  const router = renderApp('/messages');
  await click('Nouvelle conversation');
  await find();
  await screen.findByText('Écrire à Alice');
  let release!: (r: Response) => void;
  const delayed = new Promise<Response>((resolve) => {
    release = resolve;
  });
  api
    .mockImplementationOnce(async () =>
      jsonResponse(200, { id: 1, isGroup: false, name: null, createdAt: at }),
    )
    .mockImplementationOnce(() => delayed);
  await click('Écrire à Alice');
  await waitFor(() =>
    expect(api.mock.calls.at(-1)?.[0]).toBe(list + '?limit=20'),
  );
  await act(async () => {
    await router.navigate('/membres');
  });
  await act(async () => {
    release(page([direct]));
    await delayed;
  });
  expect(router.state.location.pathname).toBe('/membres');
  expect(router.state.location.search).toBe('');
});
it('should_never_restore_a_left_group_from_a_stale_response', async () => {
  const router = await open();
  await click('Quitter le groupe');
  await waitFor(() => expect(router.state.location.search).toBe(''));
  expect(screen.queryByText('Projet')).toBeNull();
  expect(screen.queryByText('Privé')).toBeNull();
});

it('should_keep_a_revoked_thread_closed_when_deletion_refresh_is_denied', async () => {
  await open();
  await click('Supprimer');
  history.mockReturnValueOnce(
    jsonResponse(404, { code: 'CONVERSATION_NOT_FOUND' }),
  );
  await click('Confirmer la suppression');
  await screen.findByText('Conversation indisponible.');
  await waitFor(() => expect(conversations).toHaveBeenCalledTimes(2));
  expect(history).toHaveBeenCalledTimes(2);
  expect(screen.queryByText('Privé')).toBeNull();
  expect(screen.queryByText('Projet')).toBeNull();
});
it('should_reject_a_wrong_conversation_acknowledgement_when_creating', async () => {
  renderApp('/messages');
  await click('Nouvelle conversation');
  await find();
  writes.mockReturnValueOnce(
    jsonResponse(201, { id: 1, isGroup: true, name: 'Projet', createdAt: at }),
  );
  await click('Écrire à Alice');
  await screen.findByText(/Action non confirmée/);
  expect(history).not.toHaveBeenCalled();
});
it('should_keep_history_and_reject_a_wrong_acknowledgement_when_leaving', async () => {
  await open();
  writes.mockReturnValueOnce(jsonResponse(200, {}));
  await click('Quitter le groupe');
  await screen.findByText(/Action non confirmée/);
  expect(screen.getByText('Privé')).toBeTruthy();
});
it('should_preserve_the_group_when_an_invitation_returns_a_different_member', async () => {
  await open();
  await click('Gérer le groupe');
  await click('Ajouter un membre');
  await find();
  writes.mockReturnValueOnce(
    jsonResponse(201, { conversationId: 1, userId: 3, addedAt: at }),
  );
  await click('Ajouter Léa');
  await screen.findByText(/Action non confirmée/);
  expect(screen.queryByRole('group', { name: 'Membre Léa' })).toBeNull();
});
it('should_let_a_user_retry_search_and_unselect_without_sending', async () => {
  search.mockReturnValueOnce(jsonResponse(503, {}));
  renderApp('/messages');
  await click('Nouveau groupe');
  await find();
  await click('Réessayer');
  await click('Sélectionner Alice');
  await click('Désélectionner Alice');
  await click('Sélectionner Alice');
  await click('Annuler');
  expect(writes).not.toHaveBeenCalled();
});
it('should_keep_masked_members_anonymous_and_allow_canceling_deletion', async () => {
  conversations.mockImplementation(() =>
    page([{ ...group, members: [me, member(2, null)] }]),
  );
  await open();
  await click('Gérer le groupe');
  await screen.findByRole('group', { name: 'Membre indisponible' });
  await click('Supprimer');
  await click('Annuler');
  expect(screen.queryByText('Confirmer la suppression')).toBeNull();
  expect(writes).not.toHaveBeenCalled();
});

it('should_refresh_the_group_preview_after_one_confirmed_send_and_read_explicitly', async () => {
  await open();
  await screen.findByText('Alice');
  fill('Message', 'a'.repeat(5001));
  await click('Envoyer');
  await screen.findByText(/5 000/);
  expect(writes).not.toHaveBeenCalled();
  const body = '🌍'.repeat(5000);
  fill('Message', body);
  writes.mockReturnValueOnce(
    jsonResponse(201, {
      id: 20,
      conversationId: 1,
      authorId: 7,
      body,
      sentAt: at,
      attachment: null,
    }),
  );
  await twice('Envoyer');
  await waitFor(() => expect(conversations).toHaveBeenCalledTimes(2));
  check(0, 'POST', path + '/messages', { body });
  await waitFor(() =>
    expect(screen.getByLabelText('Message')).toHaveProperty('value', ''),
  );
  conversations.mockImplementation(() => page([{ ...group, unreadCount: 0 }]));
  await twice('Marquer comme lu');
  await waitFor(() => expect(screen.queryByLabelText('2 non lus')).toBeNull());
  check(1, 'POST', path + '/read', { lastMessageId: 20 });
  expect(writes).toHaveBeenCalledTimes(2);
  expect(screen.queryByText('Lu')).toBeNull();
});
it('should_never_open_a_group_for_an_absent_member_even_with_a_direct_url', async () => {
  conversations.mockImplementation(() =>
    page([{ ...group, members: [alice, bob], lastMessage: sent }]),
  );
  renderApp('/messages?conversation=1');
  await screen.findByText('Conversation indisponible.');
  expect(history).not.toHaveBeenCalled();
  expect(screen.queryByText('Privé')).toBeNull();
  expect(screen.queryByText('Projet')).toBeNull();
});
it('should_clear_a_blocked_preview_when_opening_a_private_thread_is_denied', async () => {
  conversations.mockImplementation(() =>
    page([{ ...direct, lastMessage: received }]),
  );
  renderApp('/messages');
  await screen.findByText('Bonjour');
  await click('Nouvelle conversation');
  await find();
  reject('USER_NOT_FOUND', 404);
  conversations.mockImplementation(() => page([]));
  await click('Écrire à Alice');
  await screen.findByText('Destinataire indisponible.');
  expect(screen.queryByText('Bonjour')).toBeNull();
  await click('Annuler');
  expect(screen.queryByText('Destinataire indisponible.')).toBeNull();
});
it('should_retrieve_an_existing_thread_outside_the_first_page', async () => {
  conversations
    .mockReturnValueOnce(page([]))
    .mockReturnValueOnce(page([], 'older'))
    .mockImplementation(() => page([direct]));
  writes.mockReturnValueOnce(
    jsonResponse(200, { id: 1, isGroup: false, name: null, createdAt: at }),
  );
  renderApp('/messages');
  await click('Nouvelle conversation');
  await find();
  await click('Écrire à Alice');
  await screen.findByText('Privé');
  expect(conversations).toHaveBeenCalledTimes(3);
});
it('should_acquire_creator_controls_on_succession_and_handle_a_duplicate_invite', async () => {
  conversations.mockReturnValueOnce(page([{ ...group, createdById: 2 }]));
  await open();
  await click('Gérer le groupe');
  await click('Ajouter un membre');
  await find();
  reject('USER_ALREADY_MEMBER', 409);
  await click('Ajouter Léa');
  await screen.findByText('Cette personne est déjà membre.');
  await screen.findByText('Modifier le nom');
  expect(writes).toHaveBeenCalledOnce();
});
it('should_require_an_invitee_and_exclude_the_viewer_from_search', async () => {
  search.mockImplementation(() =>
    page([{ id: 7, username: 'Python', avatarUrl: null }]),
  );
  renderApp('/messages');
  await click('Nouveau groupe');
  fill('Nom du groupe', 'Essai');
  await click('Créer le groupe');
  await screen.findByText('Sélectionnez au moins un membre.');
  await find();
  await screen.findByText('Aucun autre membre trouvé.');
  expect(screen.queryByText('Sélectionner Python')).toBeNull();
  expect(writes).not.toHaveBeenCalled();
});
it('should_refetch_when_a_concurrent_delete_has_already_won', async () => {
  await open();
  await click('Supprimer');
  reject('MESSAGE_NOT_FOUND', 404);
  history.mockImplementation(() => page([received]));
  await click('Confirmer la suppression');
  await screen.findByText(/Action non confirmée/);
  expect(screen.queryByText('Privé')).toBeNull();
  expect(screen.getByText('Bonjour')).toBeTruthy();
});

it('should_keep_membership_and_draft_when_the_departure_is_cancelled', async () => {
  vi.stubGlobal(
    'confirm',
    vi.fn(() => false),
  );
  await open();
  fireEvent.change(screen.getByLabelText('Message'), {
    target: { value: 'Brouillon' },
  });
  await click('Quitter le groupe');
  expect(window.confirm).toHaveBeenCalledOnce();
  expect(writes).not.toHaveBeenCalled();
  expect(screen.getByLabelText('Message')).toHaveProperty('value', 'Brouillon');
});
