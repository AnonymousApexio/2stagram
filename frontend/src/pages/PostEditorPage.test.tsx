import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { MAX_MEDIA_BYTES, type Post } from '@2stagram/shared';
import { CURRENT_USER_KEY } from '../hooks/useCurrentUser';
import { feedKey } from '../hooks/usePost';
import { appRoutes } from '../router';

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
const revoke = vi.fn();
const detail = '/publications/3';
const edit = detail + '/modifier';
const empty = { items: [], nextCursor: null };

function reply(body: unknown, status = 200) {
  api.mockResolvedValueOnce(
    new Response(status === 204 ? null : JSON.stringify(body), { status }),
  );
}
function mount(path: string, user = 7) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  client.setQueryData(CURRENT_USER_KEY, {
    id: user,
    username: 'Alice',
    email: 'alice@example.test',
    role: 'user',
  });
  const router = createMemoryRouter(appRoutes, { initialEntries: [path] });
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { client, router };
}
beforeEach(() => {
  api.mockReset();
  revoke.mockReset();
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) =>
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
            ? Promise.resolve(Response.json({ items: [] }))
            : api(url, init),
  );
  vi.stubGlobal(
    'URL',
    class extends URL {
      static override createObjectURL = () => 'blob:preview';
      static override revokeObjectURL = revoke;
    },
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
async function click(name: string | RegExp) {
  fireEvent.click(await screen.findByRole('button', { name }));
}
async function editor(path = '/publier') {
  if (path === edit) reply({ post });
  reply({ postVisibility: 'friends' });
  const result = mount(path);
  await screen.findByText('Visibilité · Amis');
  return result;
}
function choose(type = 'image/png', size = 12) {
  const file = new File([new Uint8Array(size)], 'photo', { type });
  fireEvent.change(screen.getByLabelText('Média'), {
    target: { files: [file] },
  });
}
function describePost(value: string) {
  fireEvent.change(screen.getByLabelText('Description'), { target: { value } });
}
function calls(method: string) {
  return api.mock.calls
    .filter(([, init]) => init?.method === method)
    .map(([, init]) => init);
}

it('should_reject_when_non_owner_edits_directly', async () => {
  reply({ post });
  mount(edit, 8);
  await screen.findByText(/non autorisée/);
  expect(api).toHaveBeenCalledTimes(1);
});
it.each(['image/svg+xml', 'video/webm'])(
  'should_refuse_when_format_is_%s',
  async (type) => {
    await editor();
    choose(type);
    await click('Publier');
    await screen.findByText(/Choisissez une image/);
    expect(calls('POST')).toHaveLength(0);
  },
);
it('should_validate_when_media_missing_or_too_large_or_caption_too_long', async () => {
  await editor();
  await click('Publier');
  await screen.findByText('Choisissez un média.');
  choose('image/jpeg', MAX_MEDIA_BYTES + 1);
  await screen.findByText(/fichier dépasse/);
  describePost('😎'.repeat(2201));
  await click('Publier');
  await screen.findByText(/description dépasse/);
  expect(calls('POST')).toHaveLength(0);
});
it('should_retry_with_same_key_when_creation_conflicts_and_ignore_double_click', async () => {
  await editor();
  choose();
  await screen.findByAltText('Aperçu du média');
  reply({}, 409);
  const button = screen.getByRole('button', { name: 'Publier' });
  fireEvent.click(button);
  fireEvent.click(button);
  await screen.findByText(/Envoi en conflit/);
  expect(calls('POST')).toHaveLength(1);
  reply(post, 201);
  reply({ items: [post], nextCursor: null });
  await click('Publier');
  await screen.findByText('Bonsoir');
  const [first, second] = calls('POST');
  expect(second?.headers).toEqual(first?.headers);
  expect(first?.headers).toHaveProperty('Idempotency-Key');
  expect(first?.body).toBeInstanceOf(FormData);
  expect(revoke).toHaveBeenCalledWith('blob:preview');
});
it('should_resume_caption_only_when_media_already_saved', async () => {
  const { client } = await editor(edit);
  client.setQueryData(feedKey, {
    pages: [{ items: [post, other], nextCursor: 'opaque' }],
    pageParams: [null],
  });
  choose();
  describePost('Nouvelle');
  reply({ ...post, version: 8 });
  reply({}, 500);
  await click('Enregistrer');
  await screen.findByText(/Enregistrement impossible/);
  expect(screen.getByDisplayValue('Nouvelle')).toBeTruthy();
  reply({ ...post, version: 9, caption: 'Nouvelle' });
  reply({ post: { ...post, version: 9, caption: 'Nouvelle' } });
  await click('Enregistrer');
  await screen.findByText('Nouvelle');
  expect(client.getQueryData(feedKey)).toMatchObject({
    pages: [
      {
        items: [{ id: 3, version: 9, caption: 'Nouvelle' }, other],
        nextCursor: 'opaque',
      },
    ],
  });
  expect(calls('PUT')).toHaveLength(1);
  expect(calls('PUT')[0]?.headers).toMatchObject({ 'If-Match': '"4"' });
  expect(calls('PATCH')).toHaveLength(2);
  for (const call of calls('PATCH'))
    expect(call?.headers).toMatchObject({ 'If-Match': '"8"' });
});
it('should_preserve_draft_when_edit_conflicts_and_stop_when_deleted', async () => {
  await editor(edit);
  describePost('');
  reply({}, 412);
  await click('Enregistrer');
  await screen.findByText(/modifiée ailleurs/);
  expect(calls('PATCH')[0]?.body).toBe('{"caption":null}');
  reply({ post: { ...post, version: 9 } });
  await click(/Recharger la version/);
  await waitFor(() =>
    expect(screen.queryByText(/modifiée ailleurs/)).toBeNull(),
  );
  reply({}, 404);
  await click('Enregistrer');
  await screen.findByText(/indisponible/);
  expect(calls('PATCH')[1]?.headers).toMatchObject({ 'If-Match': '"9"' });
});
it('should_allow_one_drop_and_release_preview_when_removed', async () => {
  await editor();
  const input = screen.getByLabelText('Média');
  const file = new File(['image'], 'image.png', { type: 'image/png' });
  fireEvent.dragOver(input);
  fireEvent.drop(input, { dataTransfer: { files: [file, file] } });
  await screen.findByText('Choisissez un seul média.');
  fireEvent.drop(input, { dataTransfer: { files: [file] } });
  await screen.findByAltText('Aperçu du média');
  await click('Retirer la sélection');
  expect(screen.queryByText('image.png')).toBeNull();
  expect(revoke).toHaveBeenCalledWith('blob:preview');
});
it('should_change_key_when_retry_payload_changes', async () => {
  await editor();
  choose();
  reply({}, 415);
  await click('Publier');
  await screen.findByText(/Format refusé/);
  describePost('Autre essai');
  reply({}, 429);
  await click('Publier');
  await screen.findByText(/Trop de tentatives/);
  const [first, second] = calls('POST');
  expect(second?.headers).not.toEqual(first?.headers);
  reply({}, 413);
  await click('Publier');
  await screen.findByText(/dépasse la limite autorisée/);
  api.mockResolvedValueOnce(new Response('invalid'));
  await click('Publier');
  await screen.findByText(/Enregistrement impossible/);
});
it('should_disable_creation_when_visibility_unavailable', async () => {
  reply({}, 503);
  mount('/publier');
  await screen.findByText(/Visibilité indisponible/);
  expect(
    screen.getByRole('button', { name: 'Publier' }).hasAttribute('disabled'),
  ).toBe(true);
  const form = screen.getByRole('button', { name: 'Publier' }).closest('form');
  if (!form) throw new Error('Formulaire absent');
  expect(fireEvent.submit(form)).toBe(false);
  reply({ postVisibility: 'public' });
  await click('Réessayer');
  await screen.findByText('Visibilité · Public');
  expect(
    screen.getByRole('button', { name: 'Publier' }).hasAttribute('disabled'),
  ).toBe(false);
});
it('should_retry_loading_the_editor_when_the_first_request_fails', async () => {
  reply({}, 503);
  mount(edit);
  await screen.findByText('Chargement impossible.');
  expect(screen.queryByLabelText('Description')).toBeNull();
  reply({ post });
  reply({ postVisibility: 'friends' });
  await click('Réessayer');
  await screen.findByText('Visibilité · Amis');
  expect(screen.getByDisplayValue('Bonsoir')).toBeTruthy();
  expect(api.mock.calls.slice(0, 2).map(([url]) => url)).toEqual([
    '/api/v1/posts/3',
    '/api/v1/posts/3',
  ]);
});
it('should_block_saving_during_a_conflict_even_when_reloading_fails', async () => {
  await editor(edit);
  describePost('Ma correction');
  reply({}, 412);
  await click('Enregistrer');
  await screen.findByText(/modifiée ailleurs/);
  reply({}, 503);
  await click(/Recharger la version/);
  await screen.findByText(/Impossible de récupérer/);
  const button = screen.getByRole('button', { name: 'Enregistrer' });
  expect(button.hasAttribute('disabled')).toBe(true);
  const form = button.closest('form');
  if (!form) throw new Error('Formulaire absent');
  expect(fireEvent.submit(form)).toBe(false);
  expect(calls('PATCH')).toHaveLength(1);
  expect(screen.getByDisplayValue('Ma correction')).toBeTruthy();
  const latest = { ...post, version: 10, caption: null };
  reply({ post: latest });
  await click('Réessayer');
  await waitFor(() =>
    expect(screen.queryByText(/Impossible de récupérer/)).toBeNull(),
  );
  expect(button.hasAttribute('disabled')).toBe(true);
  reply({ post: latest });
  await click(/Recharger la version/);
  await screen.findByText('Aucune description');
  expect(screen.getByDisplayValue('Ma correction')).toBeTruthy();
  expect(button.hasAttribute('disabled')).toBe(false);
  const saved = { ...latest, caption: 'Ma correction', version: 11 };
  reply(saved);
  reply({ post: saved });
  await click('Enregistrer');
  await screen.findByRole('heading', { name: 'Publication' });
  expect(calls('PATCH')[1]?.headers).toMatchObject({ 'If-Match': '"10"' });
  expect(calls('PATCH')[1]?.body).toBe('{"caption":"Ma correction"}');
});
it('should_preserve_both_fields_and_skip_caption_when_media_is_rejected', async () => {
  const { client } = await editor(edit);
  choose();
  describePost('Brouillon');
  reply({}, 413);
  await click('Enregistrer');
  await screen.findByText(/dépasse la limite autorisée/);
  expect(screen.getByDisplayValue('Brouillon')).toBeTruthy();
  expect(screen.getByAltText('Aperçu du média')).toBeTruthy();
  expect(client.getQueryData(['posts', 'detail', 3])).toEqual(post);
  expect(calls('PATCH')).toHaveLength(0);
  await click('Retirer la sélection');
  expect(screen.getByAltText('Média actuel').getAttribute('src')).toBe(
    media.url,
  );
  const saved = { ...post, caption: 'Brouillon', version: 5 };
  reply(saved);
  reply({ post: saved });
  await click('Enregistrer');
  await screen.findByText('Brouillon');
  expect(calls('PUT')).toHaveLength(1);
  expect(calls('PATCH')[0]?.headers).toMatchObject({ 'If-Match': '"4"' });
});
it('should_only_replace_media_when_caption_stays_null', async () => {
  const original = { ...post, caption: null };
  reply({ post: original });
  reply({ postVisibility: 'public' });
  mount(edit);
  await screen.findByText('Visibilité · Public');
  expect(screen.getByLabelText('Description')).toHaveProperty('value', '');
  choose();
  const updated = { ...original, version: 5 };
  reply(updated);
  reply({ post: updated });
  await click('Enregistrer');
  await screen.findByRole('heading', { name: 'Publication' });
  expect(calls('PUT')).toHaveLength(1);
  expect(calls('PATCH')).toHaveLength(0);
});
it('should_restore_detail_without_writes_when_edit_is_cancelled', async () => {
  const { router } = await editor(edit);
  choose();
  describePost('Abandonner');
  await screen.findByAltText('Aperçu du média');
  reply({ post });
  await click('Annuler');
  await screen.findByText('Bonsoir');
  expect(router.state.location.pathname).toBe(detail);
  expect(screen.queryByDisplayValue('Abandonner')).toBeNull();
  expect(revoke).toHaveBeenCalledWith('blob:preview');
  expect(calls('PUT')).toHaveLength(0);
  expect(calls('PATCH')).toHaveLength(0);
});
it('should_keep_the_selected_media_when_picker_is_cancelled_or_drop_is_empty', async () => {
  await editor();
  choose();
  await screen.findByAltText('Aperçu du média');
  const input = screen.getByLabelText('Média');
  fireEvent.change(input, { target: { files: [] } });
  fireEvent.drop(input, { dataTransfer: { files: [] } });
  expect(screen.getByText('photo')).toBeTruthy();
  expect(screen.getByAltText('Aperçu du média')).toBeTruthy();
  expect(revoke).not.toHaveBeenCalled();
});
it('should_ignore_dropped_files_while_an_upload_is_pending', async () => {
  await editor();
  choose();
  let completeUpload!: (response: Response) => void;
  api.mockReturnValueOnce(
    new Promise<Response>((resolve) => {
      completeUpload = resolve;
    }),
  );
  await click('Publier');
  await screen.findByText('Envoi…');
  const second = new File(['autre'], 'autre.png', { type: 'image/png' });
  fireEvent.drop(screen.getByLabelText('Média'), {
    dataTransfer: { files: [second] },
  });
  completeUpload(new Response('{}', { status: 503 }));
  await screen.findByText(/Enregistrement impossible/);
  expect(screen.getByText('photo')).toBeTruthy();
  expect(screen.queryByText('autre.png')).toBeNull();
  expect(calls('POST')).toHaveLength(1);
});
it('should_discard_when_cancelled', async () => {
  await editor();
  choose('video/mp4');
  await screen.findByLabelText('Aperçu du média');
  reply(empty);
  await click('Annuler');
  await screen.findByRole('heading', { name: 'Accueil' });
  expect(calls('POST')).toHaveLength(0);
});
