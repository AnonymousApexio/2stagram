import { afterEach, beforeEach, it, expect, vi } from 'vitest';
import {
  cleanup,
  fireEvent,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import type { CommentView, PublicUser } from '@2stagram/shared';
import { ACCOUNT, jsonResponse, renderApp } from './auth-test-utils';

const api = vi.fn<typeof fetch>();
const at = '2026-12-19T13:00:00.000Z';
const author = { id: 7, username: 'Alice', avatarUrl: null };
const counts = { likeCount: 2, dislikeCount: 1, myReaction: null };
const root: CommentView = {
  commentId: 9,
  postId: 3,
  parentId: null,
  author,
  createdAt: at,
  updatedAt: at,
  deleted: false,
  content: 'Bonjour',
  ...counts,
};
const child: CommentView = {
  ...root,
  commentId: 10,
  parentId: 9,
  content: 'Salut',
  author: { ...author, id: 8, username: 'Bob' },
};
const post = {
  id: 3,
  userId: 2,
  author: { ...author, id: 2, username: 'Camille' },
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
let viewer: PublicUser;
beforeEach(() => {
  viewer = { ...ACCOUNT, role: 'user' };
  api.mockReset();
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    if (
      url === '/api/v1/notifications/unread-count' ||
      url === '/api/v1/conversations/unread-count'
    )
      return Promise.resolve(jsonResponse(200, { unreadCount: 0 }));
    if (url === '/api/v1/auth/me')
      return Promise.resolve(jsonResponse(200, viewer));
    if (url === '/api/v1/posts/3/reaction')
      return jsonResponse(200, {
        likeCount: 0,
        dislikeCount: 0,
        myReaction: null,
      });
    if (url === '/api/v1/posts/3')
      return Promise.resolve(jsonResponse(200, { post }));
    return api(url, init);
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
function reply(data: unknown, status = 200) {
  api.mockResolvedValueOnce(
    status === 204
      ? new Response(null, { status })
      : jsonResponse(status, data),
  );
}
function page(items: unknown[], nextCursor: string | null = null) {
  reply({ items, nextCursor });
}
function open() {
  renderApp('/publications/3');
}
async function mount(replies: CommentView[] = []) {
  page([{ ...root, replies }]);
  open();
  await screen.findByText('Bonjour');
}
function row(name = 'Alice') {
  return within(
    screen.getByRole('article', { name: 'Commentaire de ' + name }),
  );
}
function write(value: string, label = 'Ajouter un commentaire') {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}
function click(name: string, person?: string) {
  fireEvent.click(
    (person ? row(person) : screen).getByRole('button', { name }),
  );
}
function call(i: number) {
  return api.mock.calls.at(i)?.[1];
}
function key(i: number) {
  return new Headers(call(i)?.headers).get('Idempotency-Key');
}

it('should_retry_read_and_paginate_without_duplicate_roots_when_cursor_is_opaque', async () => {
  reply({}, 503);
  open();
  await screen.findByText(/503/);
  page([{ ...root, replies: [child] }], 'a%7C9');
  click('Réessayer');
  await screen.findByText('Salut');
  expect(api.mock.calls[0]?.[0]).toBe('/api/v1/posts/3/comments?limit=20');
  reply({}, 500);
  click('Voir plus');
  await screen.findByText(/charger la suite/);
  expect(screen.getByText('Bonjour')).toBeTruthy();
  page([
    { ...root, replies: [child] },
    { ...root, commentId: 11, content: 'Suite', replies: [] },
  ]);
  click('Réessayer');
  await screen.findByText('Suite');
  expect(api.mock.calls[3]?.[0]).toBe(
    '/api/v1/posts/3/comments?limit=20&cursor=a%257C9',
  );
  expect(screen.getAllByText('Bonjour')).toHaveLength(1);
  expect(screen.queryByText('Voir plus')).toBeNull();
});
it('should_keep_draft_and_key_when_creation_is_unavailable', async () => {
  page([]);
  open();
  await screen.findByText(/Aucun commentaire/);
  write('  Brouillon  ');
  reply({ code: 'COMMENTS_UNAVAILABLE' }, 503);
  click('Envoyer');
  click('Envoyer');
  await screen.findByText(/503/);
  expect(screen.getByLabelText('Ajouter un commentaire')).toHaveProperty(
    'value',
    '  Brouillon  ',
  );
  expect(screen.queryByText('Commentaire envoyé.')).toBeNull();
  expect(api).toHaveBeenCalledTimes(2);
  expect(call(1)).toMatchObject({
    method: 'POST',
    body: '{"content":"Brouillon"}',
    headers: { 'X-CSRF-Protection': '1' },
  });
  expect(key(1)).toBeTruthy();
  reply({ ...root, content: 'Brouillon' }, 201);
  click('Envoyer');
  await screen.findByText('Commentaire envoyé.');
  expect(key(2)).toBe(key(1));
  expect(screen.getByLabelText('Ajouter un commentaire')).toHaveProperty(
    'value',
    '',
  );
  expect(screen.getByText('Brouillon')).toBeTruthy();
  write('Nouvelle demande');
  expect(screen.queryByText('Commentaire envoyé.')).toBeNull();
  reply({}, 409);
  click('Envoyer');
  await screen.findByText(/Envoi en conflit/);
  expect(key(3)).not.toBe(key(2));
  write('Modification');
  reply({}, 429);
  click('Envoyer');
  await screen.findByText(/Trop de tentatives/);
  expect(key(4)).not.toBe(key(3));
});
it('should_validate_trimmed_text_and_unicode_before_submitting', async () => {
  await mount();
  for (const content of ['   ', 'x'.repeat(2201), 'a\0b']) {
    write(content);
    click('Envoyer');
    await screen.findByText(/2 200 caractères/);
  }
  expect(api).toHaveBeenCalledOnce();
  const content = '😎'.repeat(2200);
  write(content);
  reply({ ...root, content, commentId: 20 });
  click('Envoyer');
  await screen.findByText('Commentaire envoyé.');
  expect(call(1)?.body).toBe(JSON.stringify({ content }));
});
it('should_preserve_the_root_draft_and_attach_replies_to_the_server_root', async () => {
  await mount([child]);
  write('Brouillon principal');
  click('Répondre', 'Bob');
  write('Réponse à Bob', 'Votre réponse');
  reply({}, 503);
  click('Envoyer', 'Bob');
  await screen.findByText(/503/);
  expect(screen.getByDisplayValue('Réponse à Bob')).toBeTruthy();
  reply({ ...root, commentId: 11, parentId: 9, content: 'Réponse à Bob' });
  click('Envoyer', 'Bob');
  await screen.findByText('Réponse à Bob');
  await waitFor(() =>
    expect(screen.queryByLabelText('Votre réponse')).toBeNull(),
  );
  expect(call(1)?.body).toBe('{"content":"Réponse à Bob","parentId":10}');
  expect(key(1)).toBe(key(2));
  expect(screen.getByDisplayValue('Brouillon principal')).toBeTruthy();
  expect(screen.getAllByRole('listitem')).toHaveLength(3);
});
it('should_restrict_editing_and_deletion_to_the_comment_author_for_members', async () => {
  await mount([child]);
  expect(row('Bob').queryByText('Modifier')).toBeNull();
  expect(row('Bob').queryByText('Supprimer')).toBeNull();
  click('Modifier', 'Alice');
  expect(screen.getByLabelText('Modifier le commentaire')).toHaveProperty(
    'value',
    'Bonjour',
  );
  write('Correction', 'Modifier le commentaire');
  reply({}, 403);
  click('Enregistrer');
  await screen.findByText('Action non autorisée.');
  expect(screen.getByDisplayValue('Correction')).toBeTruthy();
  reply({ ...root, content: 'Correction' });
  click('Enregistrer');
  await waitFor(() =>
    expect(screen.queryByLabelText('Modifier le commentaire')).toBeNull(),
  );
  expect(screen.getByText('Correction')).toBeTruthy();
  expect(api.mock.calls[2]?.[0]).toBe('/api/v1/comments/9');
  expect(call(2)).toMatchObject({
    method: 'PATCH',
    body: '{"content":"Correction"}',
  });
  expect(screen.getByText('Salut')).toBeTruthy();
});
it.each(['moderator', 'admin'] as const)(
  'should_allow_deletion_but_not_editing_for_%s',
  async (role) => {
    viewer = { ...viewer, id: 42, role };
    await mount([child]);
    expect(row().queryByText('Modifier')).toBeNull();
    click('Supprimer', 'Alice');
    click('Annuler', 'Alice');
    expect(api).toHaveBeenCalledOnce();
    click('Supprimer', 'Alice');
    reply({}, 503);
    click('Confirmer la suppression');
    await screen.findByText(/503/);
    expect(screen.getByText('Bonjour')).toBeTruthy();
    reply(null, 204);
    click('Confirmer la suppression');
    await screen.findByText('Commentaire supprimé');
    expect(screen.queryByText('Bonjour')).toBeNull();
    expect(screen.getByText('Salut')).toBeTruthy();
    expect(api.mock.calls[2]?.[0]).toBe('/api/v1/comments/9');
    expect(call(2)?.method).toBe('DELETE');
  },
);
it('should_hide_deleted_content_and_retain_live_replies', async () => {
  page([{ ...root, author: null, deleted: true, replies: [child] }]);
  open();
  await screen.findByText('Commentaire supprimé');
  expect(screen.queryByText('Bonjour')).toBeNull();
  expect(screen.getAllByText('Répondre')).toHaveLength(1);
  click('Répondre', 'Bob');
  click('Annuler', 'Bob');
  expect(screen.queryByLabelText('Votre réponse')).toBeNull();
});
it('should_use_confirmed_vote_totals_and_remove_a_repeated_vote', async () => {
  await mount([child]);
  reply({ ...counts, likeCount: 6, myReaction: 'like' });
  click('J’aime 2', 'Bob');
  expect(await row('Bob').findByText('J’aime 6')).toHaveProperty(
    'ariaPressed',
    'true',
  );
  expect(row().getByText('J’aime 2')).toBeTruthy();
  expect(api.mock.calls[1]?.[0]).toBe('/api/v1/comments/10/reaction');
  expect(call(1)).toMatchObject({
    method: 'PUT',
    body: '{"reactionType":"like"}',
  });
  reply({ ...counts, myReaction: 'dislike', dislikeCount: 5 });
  click('Je n’aime pas 1', 'Bob');
  await row('Bob').findByText('Je n’aime pas 5');
  expect(call(2)?.body).toBe('{"reactionType":"dislike"}');
  reply(counts);
  click('Je n’aime pas 5', 'Bob');
  await row('Bob').findByText('Je n’aime pas 1');
  expect(call(3)?.method).toBe('DELETE');
  expect(call(3)?.body).toBeUndefined();
  expect(
    row('Bob').getByText('Je n’aime pas 1').getAttribute('aria-pressed'),
  ).toBe('false');
});
it('should_refuse_votes_without_changing_counters_when_service_fails', async () => {
  await mount();
  reply({}, 503);
  click('J’aime 2');
  await screen.findByText(/503/);
  expect(screen.getByText('J’aime 2').getAttribute('aria-pressed')).toBe(
    'false',
  );
  reply({}, 404);
  click('J’aime 2');
  await screen.findByText(/n’est plus disponible/);
});
it('should_not_confirm_mismatched_updates_or_votes', async () => {
  await mount();
  reply(counts);
  click('J’aime 2');
  await screen.findByText(/Action impossible/);
  expect(screen.getByText('J’aime 2').getAttribute('aria-pressed')).toBe(
    'false',
  );
  click('Modifier');
  write('Révision', 'Modifier le commentaire');
  reply({ ...root, commentId: 111 });
  click('Enregistrer');
  await screen.findByText(/Action impossible/);
  expect(screen.getByDisplayValue('Révision')).toBeTruthy();
  click('Annuler');
  expect(screen.getByText('Bonjour')).toBeTruthy();
});
it('should_keep_chronological_order_when_creation_precedes_loading_the_last_page', async () => {
  page([{ ...root, replies: [] }], 'suite');
  open();
  await screen.findByText('Bonjour');
  const latest = { ...root, commentId: 100, content: 'Dernier' };
  write('Dernier');
  reply(latest, 201);
  click('Envoyer');
  await screen.findByText('Commentaire envoyé.');
  expect(screen.getAllByRole('listitem')).toHaveLength(1);
  reply({}, 503);
  click('Voir plus');
  await screen.findByText(/Suite des commentaires.*503/);
  page([{ ...latest, replies: [] }]);
  click('Réessayer');
  await screen.findByText('Dernier');
  expect(screen.getAllByRole('listitem')).toHaveLength(2);
  write('Dernier');
  reply(latest);
  click('Envoyer');
  await screen.findByText('Commentaire envoyé.');
  expect(screen.getAllByRole('listitem')).toHaveLength(2);
});
it('should_remove_media_when_access_is_lost_during_a_vote', async () => {
  await mount();
  reply({ code: 'POST_NOT_FOUND', message: 'Introuvable' }, 404);
  click('J’aime 2');
  await screen.findByText(/publication est indisponible/);
  expect(screen.queryByText('Bonjour')).toBeNull();
  expect(screen.queryByText('Voyage')).toBeNull();
});
it('should_reuse_the_key_when_the_server_confirmation_cannot_be_read', async () => {
  page([]);
  open();
  await screen.findByText(/Aucun commentaire/);
  write('Bonjour');
  api.mockResolvedValueOnce(new Response('invalid'));
  click('Envoyer');
  await screen.findByText(/Action impossible/);
  expect(screen.getByDisplayValue('Bonjour')).toBeTruthy();
  expect(screen.queryByText('Commentaire envoyé.')).toBeNull();
  reply(root, 200);
  click('Envoyer');
  await screen.findByText('Commentaire envoyé.');
  expect(key(2)).toBe(key(1));
  expect(screen.getAllByRole('listitem')).toHaveLength(1);
});
it('should_hide_post_when_thread_access_is_revoked', async () => {
  reply({ code: 'POST_NOT_FOUND' }, 404);
  open();
  await screen.findByText(/publication est indisponible/);
  expect(screen.queryByText('Voyage')).toBeNull();
});
it('should_reject_wrong_parent_or_post_when_response_is_inconsistent', async () => {
  page([{ ...root, replies: [{ ...child, parentId: 99 }] }]);
  open();
  await screen.findByText(/Impossible de charger les commentaires/);
  expect(screen.queryByText('Salut')).toBeNull();
  page([]);
  click('Réessayer');
  await screen.findByText(/Aucun commentaire/);
  write('Test');
  reply({ ...root, postId: 6 });
  click('Envoyer');
  await screen.findByText(/Action impossible/);
  expect(screen.getByDisplayValue('Test')).toBeTruthy();
});

it('should_link_visible_post_and_comment_authors', async () => {
  await mount();
  for (const name of ['Camille', 'Alice'])
    expect(
      screen
        .getByRole('link', { name: 'Profil de ' + name })
        .getAttribute('href'),
    ).toBe('/profil/' + name);
});
