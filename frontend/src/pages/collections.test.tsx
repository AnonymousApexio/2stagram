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

beforeEach(() => {
  send.mockReset();
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    if (url.endsWith('/auth/me')) return jsonResponse(200, ACCOUNT);
    if (url.endsWith('/unread-count'))
      return jsonResponse(200, { unreadCount: 0 });
    return send(url, init);
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
async function click(name: string) {
  fireEvent.click(await screen.findByRole('button', { name }));
}
it('should_page_and_remove_saved_posts_when_confirmed', async () => {
  send
    .mockResolvedValueOnce(
      jsonResponse(200, {
        items: [{ ...original, saved: true }],
        nextCursor: 'abc',
      }),
    )
    .mockResolvedValueOnce(
      jsonResponse(200, {
        items: [{ ...frame, saved: true, caption: 'Cadre' }],
        nextCursor: null,
      }),
    )
    .mockResolvedValueOnce(new Response(null, { status: 204 }))
    .mockResolvedValueOnce(jsonResponse(200, { items: [], nextCursor: null }));
  renderApp('/enregistrements');
  await click('Voir plus');
  await screen.findByText('Cadre');
  expect(send.mock.calls[1]?.[0]).toContain('cursor=abc');
  fireEvent.click(
    screen.getAllByRole('button', { name: 'Retirer des enregistrements' })[0]!,
  );
  await screen.findByText('Aucune publication enregistrée.');
  expect(send.mock.calls[2]).toMatchObject([
    '/api/v1/posts/3/saved',
    { method: 'DELETE' },
  ]);
});
it('should_recover_from_an_error_on_my_reshares', async () => {
  send
    .mockResolvedValueOnce(jsonResponse(500, {}))
    .mockResolvedValueOnce(jsonResponse(200, { items: [], nextCursor: null }));
  renderApp('/mes-repartages');
  await click('Réessayer');
  await screen.findByText('Aucun repartage.');
  expect(send.mock.calls[0]?.[0]).toBe('/api/v1/users/me/reposts?limit=20');
});
it('should_allow_only_the_owner_to_clear_a_caption', async () => {
  const own = {
    ...frame,
    userId: 7,
    author: { ...author, id: 7 },
    caption: 'Ancienne',
  };
  send
    .mockResolvedValueOnce(jsonResponse(200, { post: own }))
    .mockResolvedValueOnce(
      jsonResponse(200, { ...own, caption: null, version: 2 }),
    );
  renderApp('/publications/4');
  await click('Modifier la légende');
  fireEvent.change(screen.getByLabelText('Légende du repartage (facultatif)'), {
    target: { value: '' },
  });
  await click('Valider la légende');
  await waitFor(() => expect(screen.queryByText('Ancienne')).toBeNull());
  expect(send.mock.calls[1]).toMatchObject([
    '/api/v1/posts/4',
    { method: 'PATCH', body: '{"caption":null}' },
  ]);
});

const owner = {
  ...frame,
  userId: 7,
  author: { ...author, id: 7 },
  caption: 'Ancienne',
};
it('should_confirm_only_one_save_and_reload_actor_state', async () => {
  send
    .mockResolvedValueOnce(
      jsonResponse(200, { items: [owner], nextCursor: null }),
    )
    .mockResolvedValueOnce(new Response(null, { status: 204 }))
    .mockResolvedValueOnce(
      jsonResponse(200, {
        items: [{ ...owner, saved: true }],
        nextCursor: null,
      }),
    );
  renderApp('/mes-repartages');
  const button = await screen.findByRole('button', {
    name: 'Enregistrer la publication',
  });
  fireEvent.click(button);
  fireEvent.click(button);
  await screen.findByText('Retirer des enregistrements');
  expect(send).toHaveBeenCalledTimes(3);
  expect(send.mock.calls[1]).toMatchObject([
    '/api/v1/posts/4/saved',
    { method: 'PUT', headers: { 'X-CSRF-Protection': '1' } },
  ]);
});
it('should_clear_a_saved_image_when_access_is_revoked', async () => {
  send
    .mockResolvedValueOnce(
      jsonResponse(200, {
        items: [{ ...original, saved: true }],
        nextCursor: null,
      }),
    )
    .mockResolvedValueOnce(jsonResponse(404, {}))
    .mockResolvedValueOnce(jsonResponse(200, { items: [], nextCursor: null }));
  renderApp('/enregistrements');
  await click('Retirer des enregistrements');
  await screen.findByText('Aucune publication enregistrée.');
  expect(screen.queryByText(original.caption)).toBeNull();
  expect(screen.queryByRole('img')).toBeNull();
});
it.each(['/mes-repartages', '/enregistrements'])(
  'should_not_expose_mismatched_results_on_%s',
  async (path) => {
    send.mockResolvedValueOnce(
      jsonResponse(200, { items: [frame], nextCursor: null }),
    );
    renderApp(path);
    await screen.findByText('Impossible de charger cette liste.');
    expect(screen.queryByRole('img')).toBeNull();
  },
);
it('should_allow_manual_retry_after_an_unconfirmed_save', async () => {
  send
    .mockResolvedValueOnce(jsonResponse(200, { post: frame }))
    .mockResolvedValueOnce(jsonResponse(200, {}));
  renderApp('/publications/4');
  await click('Enregistrer la publication');
  await screen.findByText(/Modification des enregistrements impossible/);
  expect(screen.queryByText('Modifier la légende')).toBeNull();
  expect(send).toHaveBeenCalledTimes(2);
});
it('should_prevent_stale_caption_overwrites_and_refetch', async () => {
  send
    .mockResolvedValueOnce(jsonResponse(200, { post: owner }))
    .mockResolvedValueOnce(jsonResponse(412, {}))
    .mockResolvedValueOnce(
      jsonResponse(200, {
        post: { ...owner, caption: 'Plus récente', version: 2 },
      }),
    );
  renderApp('/publications/4');
  await click('Modifier la légende');
  const field = screen.getByLabelText('Légende du repartage (facultatif)');
  fireEvent.change(field, { target: { value: 'x'.repeat(2201) } });
  await click('Valider la légende');
  await screen.findByText(/2 200/);
  fireEvent.change(field, { target: { value: 'Nouveau' } });
  await click('Valider la légende');
  await screen.findByText(/modifié ailleurs/);
  expect(screen.queryByText('Valider la légende')).toBeNull();
  await click('Actualiser');
  await screen.findByText('Plus récente');
});
it('should_drop_the_frame_when_access_is_lost_during_edit', async () => {
  send
    .mockResolvedValueOnce(
      jsonResponse(200, { post: { ...owner, caption: null } }),
    )
    .mockResolvedValueOnce(jsonResponse(404, {}));
  renderApp('/publications/4');
  await click('Modifier la légende');
  await click('Annuler');
  await click('Modifier la légende');
  await click('Valider la légende');
  await screen.findByText('Cette publication est indisponible.');
  expect(screen.queryByRole('img')).toBeNull();
});
it('should_reject_an_acknowledgement_for_another_frame', async () => {
  send
    .mockResolvedValueOnce(jsonResponse(200, { post: owner }))
    .mockResolvedValueOnce(jsonResponse(200, { ...owner, id: 8, version: 2 }));
  renderApp('/publications/4');
  await click('Modifier la légende');
  await click('Valider la légende');
  await screen.findByText('Modification impossible. Réessayez.');
  expect(screen.getByText('Ancienne')).toBeTruthy();
});
