import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { CURRENT_USER_KEY } from '../hooks/useCurrentUser';
import { ProfilePage } from './ProfilePage';
import { MemberSearchPage } from './MemberSearchPage';
import { EditProfilePage } from './EditProfilePage';

const api = vi.fn<typeof fetch>();
const edit = '/parametres/profil';
const profile = '/profil/aLIce';
const member = { id: 7, username: 'Alice', avatarUrl: null };
const date = '2026-12-19T13:00:00.000Z';
const basic = { ...member, bio: 'Photographie', createdAt: date };
const visitorView = { ...basic, friendsCount: 1, posts: [], nextCursor: null };
const owner = {
  ...basic,
  email: 'private@example.org',
  phone: 'privé',
  role: 'user',
  postVisibility: 'public',
  groupInvitePolicy: 'friends',
};
const photo = {
  id: 3,
  author: member,
  userId: 7,
  caption: 'Au soleil',
  publishedAt: date,
  updatedAt: date,
  version: 1,
  media: {
    url: '/api/v1/posts/3/media',
    mimeType: 'image/webp',
    size: 120,
    width: 4,
    height: 3,
  },
};
const video = {
  ...photo,
  id: 4,
  caption: null,
  media: {
    ...photo.media,
    url: '/api/v1/posts/4/media',
    mimeType: 'video/mp4',
  },
};

beforeEach(() => {
  api.mockReset();
  vi.stubGlobal('fetch', api);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
function reply(body: unknown, status = 200) {
  api.mockResolvedValueOnce(new Response(JSON.stringify(body), { status }));
}
function mount(path: string, id: number | null = 7) {
  const client = new QueryClient({
    defaultOptions: { queries: { retryDelay: 0 } },
  });
  if (id !== null) client.setQueryData(CURRENT_USER_KEY, { id });
  const router = createMemoryRouter(
    [
      { path: '/profil/:username', element: <ProfilePage /> },
      { path: '/membres', element: <MemberSearchPage /> },
      { path: edit, element: <EditProfilePage /> },
      { path: '/connexion', element: <p>Connexion</p> },
    ],
    { initialEntries: [path] },
  );
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { client, router };
}
async function click(name: string) {
  fireEvent.click(await screen.findByRole('button', { name }));
}
function change(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}
function writes() {
  return api.mock.calls
    .filter(([, init]) => init?.method === 'PATCH')
    .map(([, init]) => init);
}
async function editOwner() {
  reply(owner);
  const result = mount(edit);
  await screen.findByLabelText('Bio');
  return result;
}
function radio(group: RegExp, name: string) {
  return within(screen.getByRole('group', { name: group })).getByRole('radio', {
    name,
  });
}

it('should_show_only_public_posts_when_session_is_absent', async () => {
  reply({}, 401);
  reply({ ...visitorView, posts: [photo, video] });
  mount(profile, null);
  await screen.findByRole('heading', { name: 'Alice' });
  expect(api.mock.calls[0]?.[0]).toBe('/api/v1/auth/me');
  expect(api.mock.calls[1]?.[0]).toBe('/api/v1/users/aLIce?limit=20');
  expect(screen.getByText('Au soleil')).toBeTruthy();
  expect(
    screen
      .getByRole('link', { name: 'Se connecter pour voir la vidéo' })
      .getAttribute('href'),
  ).toBe('/publications/4');
  expect(
    screen
      .getByRole('link', { name: 'Se connecter pour voir la photo' })
      .getAttribute('href'),
  ).toBe('/publications/3');
  expect(document.querySelector('video,img')).toBeNull();
  expect(screen.queryByText('Modifier mon profil')).toBeNull();
  expect(screen.queryByText(owner.email)).toBeNull();
});
it('should_retry_session_check_when_visibility_is_uncertain', async () => {
  reply({}, 503);
  reply({}, 503);
  mount(profile, null);
  await screen.findByText('Impossible de vérifier la session.');
  expect(api.mock.calls.every(([url]) => url === '/api/v1/auth/me')).toBe(true);
  reply({}, 401);
  reply(visitorView);
  await click('Réessayer');
  await screen.findByText('Aucune publication visible.');
});
it('should_show_owner_link_and_empty_gallery_when_no_posts_are_visible', async () => {
  reply({ ...visitorView, bio: null, friendsCount: 0 });
  mount(profile);
  await screen.findByText('Aucune publication visible.');
  expect(
    screen
      .getByRole('link', { name: 'Modifier mon profil' })
      .getAttribute('href'),
  ).toBe(edit);
  expect(screen.getByText('AL')).toBeTruthy();
});
it('should_keep_loaded_posts_and_retry_when_pagination_fails', async () => {
  reply({ ...visitorView, posts: [photo], nextCursor: 'opaque%7C3' });
  mount(profile, 8);
  await screen.findByRole('link', { name: /Au soleil/ });
  expect(screen.queryByText('Modifier mon profil')).toBeNull();
  reply({}, 503);
  await click('Voir plus');
  await screen.findByText(/charger la suite/);
  expect(screen.getByRole('link', { name: /Au soleil/ })).toBeTruthy();
  reply({ ...visitorView, posts: [photo, video] });
  await click('Réessayer');
  await screen.findByText('Vidéo');
  expect(screen.getAllByRole('listitem')).toHaveLength(2);
  expect(screen.queryByText('Voir plus')).toBeNull();
  expect(api.mock.calls[2]?.[0]).toBe(
    '/api/v1/users/aLIce?limit=20&cursor=opaque%257C3',
  );
  expect(
    screen
      .getByRole('link', { name: /Publication de Alice/ })
      .getAttribute('href'),
  ).toBe('/publications/4');
});
it('should_hide_previous_results_when_profile_becomes_inaccessible', async () => {
  reply({ ...visitorView, posts: [photo], nextCursor: 'suite' });
  mount(profile, 8);
  reply({}, 404);
  await click('Voir plus');
  await screen.findByText('Profil introuvable.');
  expect(screen.queryByRole('link')).toBeNull();
  expect(screen.queryByText('Alice')).toBeNull();
});
it('should_not_request_a_malformed_username_when_opening_profile', async () => {
  mount('/profil/..%2Fme');
  await screen.findByText('Profil introuvable.');
  expect(api).not.toHaveBeenCalled();
});
it('should_reject_private_fields_and_unsafe_media_when_loading_public_data', async () => {
  reply({ ...visitorView, email: owner.email });
  mount(profile, 8);
  await screen.findByText(/Impossible de charger le profil/);
  expect(screen.queryByText(owner.email)).toBeNull();
  reply({
    ...visitorView,
    posts: [
      {
        ...photo,
        media: { ...photo.media, url: 'https://example.org/foreign' },
      },
    ],
  });
  await click('Réessayer');
  await waitFor(() => expect(api).toHaveBeenCalledTimes(2));
  await screen.findByText(/Impossible de charger le profil/);
  expect(screen.queryByRole('img')).toBeNull();
  reply({ ...visitorView, avatarUrl: '/api/v1/users/Alice/avatar' });
  await click('Réessayer');
  const image = await screen.findByRole('presentation');
  fireEvent.error(image);
  expect(screen.getByText('AL')).toBeTruthy();
});
it('should_validate_search_before_querying_and_support_keyboard_submit', async () => {
  mount('/membres');
  await screen.findByText(/premières lettres/);
  change('Début du pseudo', 'a'.repeat(31));
  fireEvent.submit(screen.getByRole('search'));
  await screen.findByText(/entre 1 et 30/);
  expect(api).not.toHaveBeenCalled();
  reply({ items: [], nextCursor: null });
  change('Début du pseudo', '  A_%  ');
  fireEvent.submit(screen.getByRole('search'));
  await screen.findByText('Aucun membre trouvé.');
  const url = new URL(String(api.mock.calls[0]?.[0]), 'http://localhost');
  expect(url.pathname).toBe('/api/v1/users');
  expect(url.searchParams.get('q')).toBe('A_%');
});
it('should_reset_cursor_when_changing_search_and_link_each_profile', async () => {
  reply({}, 503);
  mount('/membres?q=Al');
  await screen.findByText('Recherche indisponible.');
  reply({ items: [member], nextCursor: 'Alice|7' });
  await click('Réessayer');
  expect(
    (await screen.findByRole('link', { name: 'Alice' })).getAttribute('href'),
  ).toBe('/profil/Alice');
  reply({
    items: [member, { ...member, id: 8, username: 'Alix' }],
    nextCursor: null,
  });
  await click('Voir plus');
  await screen.findByText('Alix');
  expect(screen.getAllByRole('link')).toHaveLength(2);
  expect(api.mock.calls[2]?.[0]).toContain('cursor=Alice%7C7');
  reply({ items: [], nextCursor: null });
  change('Début du pseudo', 'Bob');
  await click('Rechercher');
  await screen.findByText('Aucun membre trouvé.');
  expect(api.mock.calls[3]?.[0]).not.toContain('cursor=');
  expect(screen.queryByRole('link')).toBeNull();
});
it('should_reject_invalid_queries_when_reading_search_url', async () => {
  mount('/membres?q=' + 'a'.repeat(31));
  await screen.findByText(/entre 1 et 30/);
  expect(api).not.toHaveBeenCalled();
});
it('should_deny_editing_when_owner_differs_from_session', async () => {
  reply(owner);
  mount(edit, 8);
  await screen.findByText('Modification non autorisée.');
  expect(screen.queryByRole('textbox')).toBeNull();
  expect(writes()).toHaveLength(0);
});
it('should_retry_when_session_or_profile_cannot_load', async () => {
  reply({}, 401);
  mount(edit, null);
  await screen.findByText('Session indisponible.');
  reply({ id: 7, username: 'Alice', role: 'user', email: owner.email });
  reply({}, 503);
  await click('Réessayer');
  await screen.findByText('Impossible de charger votre profil.');
  reply(owner);
  await click('Réessayer');
  await screen.findByDisplayValue('Photographie');
});
it('should_keep_stored_policy_and_omit_contacts_when_saving_only_bio', async () => {
  const { client } = await editOwner();
  expect(screen.queryByText(owner.email)).toBeNull();
  expect(client.getQueryData(['own-profile', 7])).not.toHaveProperty('phone');
  expect(client.getQueryData(['own-profile', 7])).not.toHaveProperty('email');
  expect(radio(/groupe/, 'Amis')).toHaveProperty('checked', true);
  expect(radio(/Visibilité/, 'Public')).toHaveProperty('checked', true);
  const bio = '🌍'.repeat(500);
  change('Bio', bio + 'a');
  await click('Enregistrer');
  await screen.findByText(/dépasser 500/);
  change('Bio', 'javascript:alert(1)');
  await click('Enregistrer');
  await screen.findByText(/Seuls les liens/);
  expect(writes()).toHaveLength(0);
  change('Bio', ' ' + bio + ' ');
  reply({ ...owner, bio });
  await click('Enregistrer');
  await screen.findByText('Profil enregistré.');
  expect(writes()[0]?.body).toBe(JSON.stringify({ bio }));
  expect(api.mock.calls[1]?.[0]).toBe('/api/v1/profile/me');
  expect(screen.getByText('Enregistrer')).toHaveProperty('disabled', true);
});
it('should_sync_visibility_and_keep_draft_when_server_refuses_changes', async () => {
  const { client } = await editOwner();
  fireEvent.click(radio(/Visibilité/, 'Amis'));
  fireEvent.click(radio(/groupe/, 'Public'));
  change('Bio', '   ');
  reply({}, 400);
  await click('Enregistrer');
  await screen.findByText(/Vérifiez votre bio et vos préférences/);
  expect(screen.getByLabelText('Bio')).toHaveProperty('value', '   ');
  expect(client.getQueryData(['publication-settings'])).toBeUndefined();
  reply({}, 503);
  await click('Enregistrer');
  await screen.findByText(/Enregistrement impossible/);
  const changes = {
    bio: null,
    postVisibility: 'friends',
    groupInvitePolicy: 'public',
  };
  reply({ ...owner, ...changes });
  await click('Enregistrer');
  await screen.findByText('Profil enregistré.');
  expect(writes()).toHaveLength(3);
  for (const write of writes())
    expect(JSON.parse(String(write?.body))).toStrictEqual(changes);
  expect(client.getQueryData(['publication-settings'])).toEqual({
    postVisibility: 'friends',
  });
});
it('should_send_only_one_request_when_save_is_clicked_twice', async () => {
  await editOwner();
  change('Bio', 'À vélo');
  let finish!: (response: Response) => void;
  api.mockReturnValueOnce(
    new Promise<Response>((resolve) => {
      finish = resolve;
    }),
  );
  const button = screen.getByRole('button', { name: 'Enregistrer' });
  fireEvent.click(button);
  fireEvent.click(button);
  await screen.findByText('Enregistrement…');
  finish(new Response(JSON.stringify({ ...owner, bio: 'À vélo' })));
  await screen.findByText('Profil enregistré.');
  expect(writes()).toHaveLength(1);
});
it('should_discard_unsaved_edits_when_cancelled', async () => {
  const { router } = await editOwner();
  change('Bio', 'Autre');
  reply(visitorView);
  await click('Annuler');
  await screen.findByText('Photographie');
  expect(router.state.location.pathname).toBe('/profil/Alice');
  expect(writes()).toHaveLength(0);
});
it('should_avoid_empty_patch_when_only_whitespace_changes', async () => {
  await editOwner();
  change('Bio', ' Photographie ');
  await click('Enregistrer');
  await waitFor(() =>
    expect(screen.getByLabelText('Bio')).toHaveProperty(
      'value',
      'Photographie',
    ),
  );
  expect(writes()).toHaveLength(0);
});

it('should_require_confirmation_when_closing_account', async () => {
  reply(owner);
  mount(edit);
  await click('Supprimer mon compte');
  const confirm = screen.getByRole('button', {
    name: 'Supprimer définitivement',
  });
  expect(confirm).toHaveProperty('disabled', true);
  change('Mot de passe de confirmation', 'test');
  expect(confirm).toHaveProperty('disabled', true);
  fireEvent.click(
    screen.getByLabelText(
      'Je confirme la suppression irréversible de mon compte',
    ),
  );
  expect(confirm).toHaveProperty('disabled', false);
  expect(api).toHaveBeenCalledTimes(1);
});

it('should_keep_contact_out_of_cache_when_editing_identifiers', async () => {
  const { client } = await editOwner();
  reply({ ...owner, phone: null });
  await click('Modifier mes identifiants');
  expect(await screen.findByLabelText('Adresse e-mail')).toHaveProperty(
    'value',
    owner.email,
  );
  expect(JSON.stringify(client.getQueryData(['own-profile', 7]))).not.toContain(
    owner.email,
  );
  change('Pseudo', '!');
  await click('Enregistrer les identifiants');
  await screen.findByText(/Vérifiez le pseudo/);
  change('Pseudo', 'taken');
  reply({}, 409);
  await click('Enregistrer les identifiants');
  await screen.findByText('Identifiant indisponible.');
  expect(writes()[0]?.body).toBe(JSON.stringify({ username: 'taken' }));
  reply({ username: 'Libre', email: owner.email, phone: null });
  reply({ ...owner, username: 'Libre' });
  reply({ id: 7, username: 'Libre' });
  change('Pseudo', 'Libre');
  await click('Enregistrer les identifiants');
  await screen.findByText('Identifiants modifiés.');
  expect(screen.queryByLabelText('Adresse e-mail')).toBeNull();
});
it('should_require_matching_passwords_when_changing_password', async () => {
  await editOwner();
  change('Mot de passe actuel', 'example');
  const value = 'test de changement';
  change('Nouveau mot de passe', value);
  change('Confirmer le nouveau mot de passe', 'other');
  await click('Changer le mot de passe');
  await screen.findByText('Les mots de passe ne correspondent pas.');
  change('Confirmer le nouveau mot de passe', value);
  reply({}, 401);
  await click('Changer le mot de passe');
  await screen.findByText('Mot de passe incorrect ou session expirée.');
  api.mockResolvedValueOnce(new Response(null, { status: 204 }));
  await click('Changer le mot de passe');
  await screen.findByText('Mot de passe modifié.');
  expect(screen.getByLabelText('Mot de passe actuel')).toHaveProperty(
    'value',
    '',
  );
});
it('should_send_only_the_photo_when_uploading', async () => {
  await editOwner();
  const choose = (type: string) =>
    fireEvent.change(screen.getByLabelText('Choisir une photo'), {
      target: { files: [new File(['test'], 'a.png', { type })] },
    });
  choose('image/gif');
  await click('Enregistrer la photo');
  await screen.findByText(/Choisissez un fichier/);
  const avatarUrl = '/api/v1/users/Alice/avatar';
  choose('image/png');
  reply({ avatarUrl });
  reply({ ...owner, avatarUrl });
  await click('Enregistrer la photo');
  await screen.findByText('Photo enregistrée.');
  expect(api.mock.calls[1]?.[1]?.body).toBeInstanceOf(FormData);
  api.mockResolvedValueOnce(new Response(null, { status: 204 }));
  reply(owner);
  await click('Retirer la photo');
  await screen.findByText('Photo retirée.');
});

it('should_confirm_twice_and_clear_cache_when_leaving', async () => {
  const { router, client } = await editOwner();
  await click('Supprimer mon compte');
  const confirm = () =>
    fireEvent.click(
      screen.getByLabelText(
        'Je confirme la suppression irréversible de mon compte',
      ),
    );
  change('Mot de passe de confirmation', 'test');
  confirm();
  await click('Conserver mon compte');
  await click('Supprimer mon compte');
  const proof = screen.getByLabelText('Mot de passe de confirmation');
  expect(proof).toHaveProperty('value', '');
  const form = proof.closest('form')!;
  fireEvent.submit(form);
  change('Mot de passe de confirmation', 'wrong');
  fireEvent.submit(form);
  expect(api).toHaveBeenCalledTimes(1);
  confirm();
  reply({}, 429);
  await click('Supprimer définitivement');
  await screen.findByText(/Trop de tentatives/);
  api.mockResolvedValueOnce(new Response(null, { status: 204 }));
  await click('Supprimer définitivement');
  await waitFor(() =>
    expect(router.state.location.pathname).toBe('/connexion'),
  );
  expect(client.getQueryData(CURRENT_USER_KEY)).toBeUndefined();
});
it('should_reject_wrong_owner_and_allow_cancelling_contact_changes_when_open', async () => {
  await editOwner();
  reply({ ...owner, id: 9 });
  await click('Modifier mes identifiants');
  await screen.findByText(/Opération impossible/);
  expect(screen.queryByLabelText('Adresse e-mail')).toBeNull();
  reply({ ...owner, phone: '+33612345678' });
  await click('Modifier mes identifiants');
  await screen.findByLabelText('Téléphone');
  change('Téléphone', '');
  change('Adresse e-mail', 'new@example.org');
  reply({}, 500);
  await click('Enregistrer les identifiants');
  await screen.findByText(/Opération impossible/);
  expect(writes()[0]?.body).toBe(
    JSON.stringify({ email: 'new@example.org', phone: null }),
  );
  await click('Fermer');
  expect(screen.queryByLabelText('Téléphone')).toBeNull();
});
it('should_block_weak_passwords_and_parallel_forms_when_saving', async () => {
  await editOwner();
  change('Mot de passe actuel', 'test');
  for (const label of [
    'Nouveau mot de passe',
    'Confirmer le nouveau mot de passe',
  ])
    change(label, 'abc');
  await click('Changer le mot de passe');
  await screen.findByText(/Vérifiez vos mots/);
  const input = screen.getByLabelText('Choisir une photo');
  fireEvent.change(input, {
    target: { files: [new File(['test'], 'photo.png', { type: 'image/png' })] },
  });
  reply({}, 415);
  const form = input.closest('form')!;
  fireEvent.submit(form);
  fireEvent.submit(form);
  await screen.findByText(/Photo refusée/);
  expect(api).toHaveBeenCalledTimes(2);
});
