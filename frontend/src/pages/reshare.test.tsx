import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeEach, afterEach, it, expect, vi } from 'vitest';
import { renderApp, ACCOUNT, jsonResponse } from './auth-test-utils';
const created = '2026-12-20T14:00:00.000Z';
const author = { id: 1, username: 'Alice', avatarUrl: null };
const original = {
  id: 3,
  author,
  userId: 1,
  caption: 'Légende originale',
  publishedAt: created,
  updatedAt: created,
  version: 1,
  media: {
    url: '/api/v1/posts/3/media',
    mimeType: 'image/webp',
    size: 64,
    width: 50,
    height: 50,
  },
};
const frame = {
  ...original,
  id: 4,
  userId: 2,
  author: { ...author, id: 2, username: 'Bob' },
  caption: null,
  media: null,
  sourcePostId: 3,
  rootPostId: 3,
  source: { id: 3, author, caption: original.caption },
  root: original,
};
const send = vi.fn<typeof fetch>();
function open(post: unknown) {
  vi.stubGlobal('fetch', async (url: string, options: RequestInit) => {
    if (url.endsWith('/auth/me')) return jsonResponse(200, ACCOUNT);
    if (url.endsWith('/unread-count'))
      return jsonResponse(200, { unreadCount: 0 });
    if (url.endsWith('/reshares')) return send(url, options);
    if (url.endsWith('/reaction'))
      return jsonResponse(200, {
        likeCount: 0,
        dislikeCount: 0,
        myReaction: null,
      });
    if (url.includes('/comments?'))
      return jsonResponse(200, { items: [], nextCursor: null });
    return jsonResponse(200, { post });
  });
  renderApp('/publications/4');
}
async function click(name: string) {
  fireEvent.click(await screen.findByRole('button', { name }));
}
beforeEach(() => send.mockReset());
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('should_show_the_root_only_when_still_available', async () => {
  open(frame);
  await screen.findByText('Légende originale');
  expect(screen.getByRole('img')).toHaveProperty(
    'src',
    expect.stringContaining('/api/v1/posts/3/media'),
  );
  expect(
    screen
      .getByRole('link', { name: 'Voir la publication d’origine' })
      .getAttribute('href'),
  ).toBe('/publications/3');
  expect(
    screen.queryByRole('group', { name: 'Votes de la publication' }),
  ).toBeNull();
  expect(screen.queryByLabelText('Ajouter un commentaire')).toBeNull();
});

it('should_show_only_the_frame_when_root_is_hidden', async () => {
  open({ ...frame, source: null, root: null });
  await screen.findByText('Publication indisponible');
  expect(screen.queryByText('Légende originale')).toBeNull();
  expect(screen.queryByRole('img')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Repartager' })).toBeNull();
});
it('should_not_share_a_chain_containing_my_own_source', async () => {
  open({
    ...frame,
    sourcePostId: 9,
    source: {
      ...frame.source,
      id: 9,
      author: { ...author, id: ACCOUNT.id, username: 'Moi' },
    },
  });
  await screen.findByText('Via Moi');
  expect(screen.queryByText('Repartager')).toBeNull();
});
it('should_ignore_double_clicks_and_reuse_the_key_when_retrying', async () => {
  open(frame);
  await click('Repartager');
  await click('Annuler');
  expect(send).not.toHaveBeenCalled();
  await click('Repartager');
  send
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce(jsonResponse(200, { postId: 5 }));
  const confirm = screen.getByRole('button', {
    name: 'Confirmer le repartage',
  });
  fireEvent.click(confirm);
  fireEvent.click(confirm);
  await screen.findByText(/Repartage impossible/);
  expect(send).toHaveBeenCalledOnce();
  await click('Confirmer le repartage');
  const link = await screen.findByRole('link', { name: 'Voir mon repartage' });
  expect(link.getAttribute('href')).toBe('/publications/5');
  const [first, second] = send.mock.calls;
  expect(first?.[0]).toBe('/api/v1/posts/4/reshares');
  expect(first?.[1]?.body).toBe('{}');
  const key = new Headers(first?.[1]?.headers).get('Idempotency-Key');
  expect(key).toBeTruthy();
  expect(new Headers(second?.[1]?.headers).get('Idempotency-Key')).toBe(key);
});

it.each([
  [403, 'FORBIDDEN', /votre propre/],
  [404, 'POST_NOT_FOUND', /plus disponible/],
  [422, 'RESTRICTED', /publiques/],
  [409, 'ALREADY_SHARED', /déjà été/],
  [409, 'IDEMPOTENCY_CONFLICT', /conflit/],
  [403, 'CSRF_REJECTED', /Session à vérifier/],
  [500, 'INTERNAL_ERROR', /impossible/],
] as const)(
  'should_explain_%s_when_reshare_is_refused_%s',
  async (status, code, message) => {
    open(frame);
    send.mockResolvedValueOnce(jsonResponse(status, { code, message: 'API' }));
    await click('Repartager');
    await click('Confirmer le repartage');
    await screen.findByText(message);
    expect(screen.queryByText('Voir mon repartage')).toBeNull();
  },
);
it('should_refuse_a_mismatched_root_before_displaying_it', async () => {
  open({ ...frame, rootPostId: 75 });
  await waitFor(() =>
    expect(screen.getByRole('alert').textContent).toContain(
      'Impossible de charger',
    ),
  );
  expect(screen.queryByRole('img')).toBeNull();
});

it('should_not_offer_editing_when_withdrawing_a_reshare', async () => {
  open({
    ...frame,
    userId: ACCOUNT.id,
    author: { ...frame.author, id: ACCOUNT.id, username: ACCOUNT.username },
  });
  await click('Retirer mon repartage');
  expect(screen.queryByRole('link', { name: 'Modifier' })).toBeNull();
  await screen.findByText('Retirer ce repartage ?');
  await click('Annuler');
  await screen.findByRole('button', { name: 'Retirer mon repartage' });
});

it('should_omit_original_links_when_a_profile_reshare_is_inaccessible', async () => {
  const visible = { ...frame, id: 11 };
  vi.stubGlobal('fetch', async (url: string) => {
    if (url.endsWith('/auth/me')) return jsonResponse(200, ACCOUNT);
    return jsonResponse(200, {
      id: 2,
      username: 'Bob',
      bio: null,
      avatarUrl: null,
      createdAt: created,
      friendsCount: 0,
      posts: [visible, { ...frame, source: null, root: null }],
      nextCursor: null,
    });
  });
  renderApp('/profil/Bob');
  await screen.findByText('Repartage de Alice');
  expect(
    screen.getByText('Publication indisponible').getAttribute('href'),
  ).toBe('/publications/4');
  expect(screen.queryByText('Légende originale')).toBeNull();
});

it('should_rotate_the_key_when_the_caption_changes', async () => {
  open(frame);
  await click('Repartager');
  const field = screen.getByLabelText('Légende du repartage (facultatif)');
  send
    .mockRejectedValueOnce(new Error())
    .mockResolvedValueOnce(jsonResponse(201, { postId: 9 }));
  fireEvent.change(field, { target: { value: '  premier  ' } });
  await click('Confirmer le repartage');
  await screen.findByText(/Repartage impossible/);
  fireEvent.change(field, { target: { value: 'second' } });
  await click('Confirmer le repartage');
  await screen.findByText('Voir mon repartage');
  expect(send.mock.calls.map((call) => call[1]?.body)).toEqual([
    '{"caption":"premier"}',
    '{"caption":"second"}',
  ]);
  const keys = send.mock.calls.map((call) =>
    new Headers(call[1]?.headers).get('Idempotency-Key'),
  );
  expect(keys[0]).not.toBe(keys[1]);
});
