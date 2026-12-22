import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  act,
  cleanup,
  fireEvent,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { ACCOUNT, jsonResponse, renderApp } from './auth-test-utils';

const at = '2026-12-21T11:00:00Z';
const root = '/api/v1/conversations';
const me = { userId: ACCOUNT.id, username: ACCOUNT.username, addedAt: at };
function row(id: number, username: string) {
  return {
    id,
    conversationId: id,
    username,
    isGroup: false,
    name: null,
    createdById: 7,
    members: [me, { userId: id, username, addedAt: at }],
    unreadCount: 0,
    lastMessage: null,
  };
}
const alice = row(1, 'Alice'),
  bob = row(2, 'Bob'),
  claire = row(3, 'Claire');
const group = {
  ...alice,
  name: 'Equipe',
  username: 'Equipe',
  isGroup: true,
  members: [me],
};
const message = {
  messageId: 17,
  sentAt: at,
  body: 'Accord',
  author: { id: 7, username: 'Python' },
  mine: true,
  unavailable: false,
  isDeleted: false,
  isMasked: false,
  attachment: null,
};
const hidden = { ...message, unavailable: true, author: null, body: null };
const sent = {
  id: 17,
  sentAt: at,
  conversationId: 1,
  body: 'Accord',
  authorId: 7,
  attachment: null,
};
const created = { id: 3, name: null, isGroup: false, createdAt: at };
const inbox = vi.fn<() => Response | Promise<Response>>();
const history = vi.fn<(path: string) => Response | Promise<Response>>();
const write = vi.fn<() => Response | Promise<Response>>();
const page = (items: unknown[], nextCursor: string | null = null) =>
  jsonResponse(200, { items, nextCursor });
beforeEach(() => {
  vi.stubGlobal(
    'confirm',
    vi.fn(() => true),
  );
  inbox.mockReset().mockImplementation(() => page([alice, bob]));
  history.mockReset().mockImplementation(() => page([]));
  write.mockReset().mockImplementation(() => jsonResponse(200, created));
  vi.stubGlobal('fetch', async (path: string, init: RequestInit) => {
    if (path.endsWith('/auth/me')) return jsonResponse(200, ACCOUNT);
    if (path.endsWith('/unread-count'))
      return jsonResponse(200, { unreadCount: 0 });
    if (path.startsWith('/api/v1/users?'))
      return page([{ id: 3, username: 'Claire', avatarUrl: null }]);
    if (init.method !== 'GET') return write();
    if (path.startsWith(root + '?')) return inbox();
    return history(path);
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
async function click(name: string | RegExp) {
  fireEvent.click(await screen.findByRole('button', { name }));
}
async function resume() {
  await click('Nouvelle conversation');
  fireEvent.change(screen.getByLabelText('Début du pseudo'), {
    target: { value: 'Cl' },
  });
  await click('Rechercher');
  await click('Écrire à Claire');
}
async function send() {
  fireEvent.change(await screen.findByLabelText('Message'), {
    target: { value: 'Accord' },
  });
  await click('Envoyer');
  await waitFor(() => expect(write).toHaveBeenCalledOnce());
}
function delayed() {
  let finish!: (response: Response) => void;
  const response = new Promise<Response>((resolve) => {
    finish = resolve;
  });
  return {
    response,
    release: async (value: Response) =>
      act(async () => {
        finish(value);
        await response;
      }),
  };
}
it('should_keep_deleted_masked_and_video_previews_private_across_pages', async () => {
  inbox
    .mockReturnValueOnce(
      page([{ ...alice, lastMessage: { ...hidden, isDeleted: true } }], 'next'),
    )
    .mockReturnValueOnce(
      page([
        { ...bob, lastMessage: { ...hidden, isMasked: true } },
        {
          ...claire,
          lastMessage: {
            ...message,
            body: null,
            attachment: {
              url: root + '/3/messages/17/attachment',
              mimeType: 'video/mp4',
              size: 1024,
            },
          },
        },
      ]),
    );
  renderApp('/messages');
  await click('Voir plus de conversations');
  for (const [name, label] of [
    [/Alice/, 'Message supprimé'],
    [/Bob/, 'Message indisponible'],
    [/Claire/, 'Vidéo jointe'],
  ] as const) {
    const contact = await screen.findByRole('button', { name });
    expect(within(contact).getByText(label)).toBeTruthy();
  }
  expect(document.querySelector('video,img[src]')).toBeNull();
  expect(history).not.toHaveBeenCalled();
  expect(write).not.toHaveBeenCalled();
});
it.each([null, 'next'])(
  'should_stop_looking_for_a_revoked_thread_at_cursor_%s',
  async (cursor) => {
    inbox
      .mockReturnValueOnce(page([alice]))
      .mockReturnValueOnce(page([alice], 'next'))
      .mockReturnValueOnce(page([bob], cursor));
    renderApp('/messages');
    await resume();
    await screen.findByText('Conversation indisponible.');
    expect(inbox).toHaveBeenCalledTimes(3);
    expect(history).not.toHaveBeenCalled();
    expect(screen.queryByLabelText('Message')).toBeNull();
    await click(/Bob/);
    await screen.findByLabelText('Message');
    expect(history).toHaveBeenCalledWith(root + '/2/messages?limit=20');
  },
);
it('should_respect_back_navigation_during_a_slow_continuation', async () => {
  const slow = delayed();
  inbox
    .mockReturnValueOnce(page([alice, bob]))
    .mockReturnValueOnce(page([alice, bob], 'next'))
    .mockReturnValueOnce(slow.response);
  const router = renderApp('/messages?conversation=1');
  await click(/Bob/);
  await screen.findByRole('heading', { name: 'Bob' });
  await resume();
  await waitFor(() => expect(inbox).toHaveBeenCalledTimes(3));
  await act(async () => {
    await router.navigate(-1);
  });
  await slow.release(page([claire]));
  expect(router.state.location.search).toBe('?conversation=1');
  await screen.findByRole('heading', { name: 'Alice' });
  expect(history).not.toHaveBeenCalledWith(root + '/3/messages?limit=20');
});
it('should_keep_the_previous_selection_when_a_resume_post_returns_after_back', async () => {
  const slow = delayed();
  write.mockReturnValueOnce(slow.response);
  const router = renderApp('/messages?conversation=1');
  await click(/Bob/);
  await screen.findByRole('heading', { name: 'Bob' });
  await resume();
  await waitFor(() => expect(write).toHaveBeenCalledOnce());
  await act(async () => {
    await router.navigate(-1);
  });
  await slow.release(jsonResponse(200, created));
  expect(router.state.location.search).toBe('?conversation=1');
  await screen.findByRole('heading', { name: 'Alice' });
  expect(inbox).toHaveBeenCalledOnce();
});
it('should_keep_the_returned_thread_open_when_leaving_a_group_completes_late', async () => {
  const slow = delayed();
  inbox
    .mockReturnValueOnce(page([group, bob]))
    .mockImplementation(() => page([bob]));
  write.mockReturnValueOnce(slow.response);
  const router = renderApp('/messages?conversation=2');
  await click(/Equipe/);
  await click('Quitter le groupe');
  await waitFor(() => expect(write).toHaveBeenCalledOnce());
  await act(async () => {
    await router.navigate(-1);
  });
  await slow.release(new Response(null, { status: 204 }));
  await waitFor(() => expect(screen.queryByText('Equipe')).toBeNull());
  expect(router.state.location.search).toBe('?conversation=2');
  expect(screen.getByRole('heading', { name: 'Bob' })).toBeTruthy();
});
it('should_preserve_the_draft_when_the_active_thread_is_selected_again', async () => {
  renderApp('/messages?conversation=1');
  fireEvent.change(await screen.findByLabelText('Message'), {
    target: { value: 'En cours' },
  });
  await click(/Alice/);
  expect(await screen.findByLabelText('Message')).toHaveProperty(
    'value',
    'En cours',
  );
  expect(history).toHaveBeenCalledOnce();
});
it('should_keep_the_current_draft_when_the_previous_history_is_denied', async () => {
  const slow = delayed();
  history.mockReturnValueOnce(slow.response);
  renderApp('/messages?conversation=1');
  await waitFor(() => expect(history).toHaveBeenCalledOnce());
  await click(/Bob/);
  const field = await screen.findByLabelText('Message');
  fireEvent.change(field, { target: { value: 'Pour Bob' } });
  await slow.release(jsonResponse(404, { code: 'CONVERSATION_NOT_FOUND' }));
  await waitFor(() => expect(screen.queryByText('Alice')).toBeNull());
  expect(screen.getByLabelText('Message')).toHaveProperty('value', 'Pour Bob');
  expect(screen.getByRole('heading', { name: 'Bob' })).toBeTruthy();
});
it('should_not_duplicate_a_message_already_received_before_the_post_returns', async () => {
  const slow = delayed();
  write.mockReturnValueOnce(slow.response);
  renderApp('/messages?conversation=1');
  await send();
  await click(/Bob/);
  await screen.findByRole('heading', { name: 'Bob' });
  history.mockReturnValueOnce(page([message]));
  await click(/Alice/);
  await screen.findByText('Accord');
  await slow.release(jsonResponse(201, sent));
  await waitFor(() => expect(inbox).toHaveBeenCalledTimes(2));
  expect(screen.getAllByText('Accord')).toHaveLength(1);
  expect(write).toHaveBeenCalledOnce();
});
it('should_not_restore_an_evicted_history_when_sending_finishes_elsewhere', async () => {
  const slow = delayed();
  write.mockReturnValueOnce(slow.response);
  renderApp('/messages?conversation=1');
  await send();
  await click(/Bob/);
  await screen.findByRole('heading', { name: 'Bob' });
  fireEvent.change(screen.getByLabelText('Message'), {
    target: { value: 'Pour Bob' },
  });
  await slow.release(jsonResponse(201, sent));
  await waitFor(() => expect(inbox).toHaveBeenCalledTimes(2));
  expect(screen.queryByText('Accord')).toBeNull();
  expect(screen.getByLabelText('Message')).toHaveProperty('value', 'Pour Bob');
});
it('should_ignore_the_second_click_on_a_reordered_invitee_list', async () => {
  renderApp('/messages');
  await click('Nouveau groupe');
  fireEvent.change(screen.getByLabelText('Début du pseudo'), {
    target: { value: 'Cl' },
  });
  await click('Rechercher');
  const select = await screen.findByRole('button', {
    name: 'Sélectionner Claire',
  });
  fireEvent.click(select, { detail: 2 });
  expect(screen.queryByText('Désélectionner Claire')).toBeNull();
  fireEvent.click(select, { detail: 1 });
  expect(screen.getByText('Désélectionner Claire')).toBeTruthy();
  expect(write).not.toHaveBeenCalled();
});
it('should_revoke_an_unplayable_preview_and_recover_after_canceling_the_picker', async () => {
  const revoke = vi.fn();
  vi.stubGlobal(
    'URL',
    class extends URL {
      static override createObjectURL = () => 'blob:movie';
      static override revokeObjectURL = revoke;
    },
  );
  renderApp('/messages?conversation=1');
  const input = await screen.findByLabelText('Pièce jointe');
  fireEvent.change(input, { target: { files: [] } });
  expect(screen.queryByRole('alert')).toBeNull();
  fireEvent.change(input, {
    target: { files: [new File(['bad'], 'clip.mp4', { type: 'video/mp4' })] },
  });
  fireEvent.error(await screen.findByLabelText('Aperçu de la vidéo'));
  await screen.findByRole('alert');
  expect(revoke).toHaveBeenCalledWith('blob:movie');
  await click('Retirer la pièce jointe');
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.getByLabelText('Message')).toHaveProperty('disabled', false);
  expect(write).not.toHaveBeenCalled();
});
it.each(['wrong-thread', 'invalid-json'])(
  'should_keep_the_last_member_in_control_when_rename_returns_%s',
  async (kind) => {
    inbox.mockImplementation(() => page([group]));
    write.mockReturnValueOnce(
      kind === 'invalid-json'
        ? new Response('incomplete', { status: 200 })
        : jsonResponse(200, { id: 2, name: 'Equipe B', updatedAt: at }),
    );
    renderApp('/messages?conversation=1');
    await screen.findByText('1 membre');
    await click('Gérer le groupe');
    await click('Modifier le nom');
    fireEvent.change(screen.getByLabelText('Nom du groupe'), {
      target: { value: 'Equipe B' },
    });
    await click('Enregistrer');
    await screen.findByText(/Action non confirmée/);
    expect(screen.getByRole('heading', { name: 'Equipe' })).toBeTruthy();
    expect(screen.getByLabelText('Nom du groupe')).toHaveProperty(
      'value',
      'Equipe B',
    );
    expect(write).toHaveBeenCalledOnce();
  },
);
