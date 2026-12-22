import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { ACCOUNT, jsonResponse, renderApp } from './auth-test-utils';

const at = '2026-12-21T11:00:00Z';
const path = '/api/v1/conversations/1/messages';
const url = path + '/42/attachment';
const attachment = { url, mimeType: 'image/webp', size: 52 };
const sent = {
  id: 42,
  conversationId: 1,
  authorId: 7,
  sentAt: at,
  body: null,
  attachment,
};
const message = {
  messageId: 42,
  sentAt: at,
  body: null,
  attachment,
  author: { id: 3, username: 'Alice' },
  mine: false,
  unavailable: false,
  isDeleted: false,
  isMasked: false,
};
const thread = {
  id: 1,
  conversationId: 1,
  username: 'Alice',
  unreadCount: 0,
  name: null,
  isGroup: false,
  createdById: 7,
  members: [
    { userId: 7, username: 'Python', addedAt: at },
    { userId: 3, username: 'Alice', addedAt: at },
  ],
  lastMessage: null,
};
const post = vi.fn<typeof fetch>();
const create = vi.fn(() => 'blob:local');
const revoke = vi.fn();
let history: unknown[], last: unknown;
function page(items: unknown[]) {
  return jsonResponse(200, { items, nextCursor: null });
}
beforeEach(() => {
  history = [];
  last = null;
  post.mockReset().mockImplementation(async () => jsonResponse(201, sent));
  create.mockClear();
  revoke.mockClear();
  vi.stubGlobal(
    'URL',
    class extends URL {
      static override createObjectURL = create;
      static override revokeObjectURL = revoke;
    },
  );
  vi.stubGlobal('fetch', async (address: string, init: RequestInit) => {
    if (address.endsWith('/auth/me')) return jsonResponse(200, ACCOUNT);
    if (address.endsWith('/unread-count'))
      return jsonResponse(200, { unreadCount: 0 });
    if (init.method === 'POST') return post(address, init);
    if (address.includes('/messages?')) return page(history);
    return page([
      { ...thread, lastMessage: last },
      { ...thread, id: 2, conversationId: 2, username: 'Bob' },
    ]);
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const pick = () => screen.getByLabelText('Pièce jointe');
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const file = (type = 'image/png', name = 'photo.png') =>
  new File(['test'], name, { type });
function choose(...files: File[]) {
  fireEvent.change(pick(), { target: { files } });
}
async function open() {
  renderApp('/messages?conversation=1');
  await screen.findByLabelText('Message');
}
function twice() {
  const send = button('Envoyer');
  fireEvent.click(send);
  fireEvent.click(send);
}
it.each(['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'video/mp4'])(
  'should_preview_and_revoke_when_canceling_%s',
  async (type) => {
    await open();
    const video = type === 'video/mp4';
    choose(file(type, video ? 'test.mp4' : 'photo'));
    const preview = video
      ? await screen.findByLabelText('Aperçu de la vidéo')
      : await screen.findByAltText('Aperçu de l’image');
    expect(preview.getAttribute('src')).toBe('blob:local');
    expect(screen.getByLabelText('Message')).toHaveProperty('disabled', true);
    fireEvent.click(button('Retirer la pièce jointe'));
    expect(revoke).toHaveBeenCalledWith('blob:local');
    expect(screen.getByLabelText('Message')).toHaveProperty('disabled', false);
    expect(post).not.toHaveBeenCalled();
  },
);
it('should_revoke_when_replacing_switching_and_unmounting', async () => {
  await open();
  choose(file());
  choose(file('image/gif'));
  expect(revoke).toHaveBeenCalledTimes(1);
  fireEvent.click(button(/Bob/));
  await screen.findByRole('heading', { name: 'Bob' });
  expect(revoke).toHaveBeenCalledTimes(2);
  choose(file());
  cleanup();
  expect(revoke).toHaveBeenCalledTimes(3);
});
it('should_refuse_empty_oversize_multiple_and_svg_files', async () => {
  await open();
  for (const files of [
    [new File([], 'empty.png', { type: 'image/png' })],
    [file('image/svg+xml', 'a.svg')],
    [file('image/png', 'a.SVG')],
    [file('application/octet-stream')],
    [file(), file()],
    [
      new File([new Uint8Array(25 * 1024 * 1024 + 1)], 'big.png', {
        type: 'image/png',
      }),
    ],
  ]) {
    choose(...files);
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(pick().getAttribute('aria-invalid')).toBe('true');
  }
  expect(create).not.toHaveBeenCalled();
  expect(post).not.toHaveBeenCalled();
});
it('should_exclude_attachments_when_text_is_present', async () => {
  await open();
  fireEvent.change(screen.getByLabelText('Message'), {
    target: { value: 'Brouillon' },
  });
  expect(pick()).toHaveProperty('disabled', true);
  expect(post).not.toHaveBeenCalled();
});
it('should_send_only_file_once_at_the_limit_and_render_the_checked_image', async () => {
  await open();
  const image = new File([new Uint8Array(25 * 1024 * 1024)], 'image.png', {
    type: 'image/png',
  });
  choose(image);
  twice();
  await waitFor(() => expect(post).toHaveBeenCalledOnce());
  const [address, init] = post.mock.calls[0] ?? [];
  expect(address).toBe(path);
  expect(init?.headers).toMatchObject({ 'X-CSRF-Protection': '1' });
  expect(init?.headers).not.toHaveProperty('Content-Type');
  const form = init?.body;
  if (!(form instanceof FormData)) throw new Error('Expected multipart');
  expect([...form.keys()]).toEqual(['file']);
  expect(form.get('file')).toBe(image);
  expect((await screen.findByAltText('Image jointe')).getAttribute('src')).toBe(
    url,
  );
  expect(revoke).toHaveBeenCalledTimes(1);
  expect(button('Supprimer')).toBeTruthy();
});
it('should_preserve_the_preview_without_replay_on_network_failure', async () => {
  post.mockRejectedValueOnce(new Error('offline'));
  await open();
  choose(file());
  twice();
  await screen.findByText(/Envoi non confirmé/);
  fireEvent.online(window);
  expect(screen.getByAltText('Aperçu de l’image')).toBeTruthy();
  expect(post).toHaveBeenCalledOnce();
  expect(revoke).not.toHaveBeenCalled();
  fireEvent.click(button('Retirer la pièce jointe'));
  expect(screen.queryByText(/Envoi non confirmé/)).toBeNull();
});
it('should_discard_local_media_when_access_is_revoked', async () => {
  post.mockResolvedValueOnce(
    jsonResponse(404, { code: 'CONVERSATION_NOT_FOUND' }),
  );
  await open();
  choose(file());
  twice();
  await screen.findByText('Conversation indisponible.');
  expect(revoke).toHaveBeenCalledOnce();
  expect(screen.queryByAltText('Aperçu de l’image')).toBeNull();
});
it('should_render_video_without_autoplay_and_handle_denied_media', async () => {
  history = [
    { ...message, attachment: { ...attachment, mimeType: 'video/mp4' } },
  ];
  await open();
  const video = screen.getByLabelText('Vidéo jointe');
  expect(video).toHaveProperty('controls', true);
  expect(video).toHaveProperty('autoplay', false);
  expect(video.getAttribute('preload')).toBe('metadata');
  expect(video.getAttribute('src')).toBe(url);
  fireEvent.error(video);
  await screen.findByText('Pièce jointe indisponible.');
  expect(screen.queryByLabelText('Vidéo jointe')).toBeNull();
});
it.each([
  'https://invalid.test/x',
  '//invalid.test/a',
  url + '?x=1',
  url + '#a',
  url + '/../attachment',
  url.replace('/42/', '/43/'),
  url.replace('/1/', '/2/'),
])('should_reject_history_url_%s', async (bad) => {
  history = [{ ...message, attachment: { ...attachment, url: bad } }];
  renderApp('/messages?conversation=1');
  await screen.findByText('Conversation indisponible.');
  expect(document.querySelector('img[src],video[src]')).toBeNull();
});
it('should_reject_an_injected_url_in_a_send_acknowledgement', async () => {
  post.mockResolvedValueOnce(
    jsonResponse(201, {
      ...sent,
      attachment: { ...attachment, url: url + '?bad' },
    }),
  );
  await open();
  choose(file());
  twice();
  await screen.findByText(/Envoi non confirmé/);
  expect(screen.queryByAltText('Image jointe')).toBeNull();
  expect(screen.getByAltText('Aperçu de l’image')).toBeTruthy();
});
it('should_show_only_a_label_in_the_inbox_and_no_media_for_masked_or_deleted_messages', async () => {
  last = message;
  history = [
    {
      ...message,
      attachment: null,
      unavailable: true,
      isMasked: true,
      author: null,
    },
    {
      ...message,
      messageId: 41,
      attachment: null,
      unavailable: true,
      isDeleted: true,
      author: null,
    },
  ];
  renderApp('/messages');
  await screen.findByText('Image jointe');
  fireEvent.click(button(/Alice/));
  await screen.findByText('Message indisponible');
  await screen.findByText('Message supprimé');
  expect(document.querySelector('img[src],video[src]')).toBeNull();
});
it.each([
  {
    ...message,
    body: 'mixed',
    attachment: { ...attachment, url: url + '?bad' },
  },
  { ...message, isMasked: true, unavailable: true, author: null },
  { ...message, attachment: { ...attachment, mimeType: 'image/svg+xml' } },
])(
  'should_reject_invalid_media_metadata_when_loading_history %#',
  async (invalid) => {
    history = [invalid];
    renderApp('/messages?conversation=1');
    await screen.findByText('Conversation indisponible.');
    expect(document.querySelector('img[src],video[src]')).toBeNull();
  },
);
it('should_display_legacy_seed_text_with_its_authorized_image', async () => {
  history = [{ ...message, body: 'Ancien texte' }];
  await open();
  expect(screen.getByText('Ancien texte')).toBeTruthy();
  expect(screen.getByAltText('Image jointe').getAttribute('src')).toBe(url);
});
it('should_reject_mixed_acknowledgements_for_new_uploads', async () => {
  post.mockResolvedValueOnce(jsonResponse(201, { ...sent, body: 'mixed' }));
  await open();
  choose(file());
  twice();
  await screen.findByText(/Envoi non confirmé/);
  expect(screen.queryByAltText('Image jointe')).toBeNull();
});
it('should_warn_when_a_local_preview_cannot_decode', async () => {
  await open();
  choose(file());
  fireEvent.error(screen.getByAltText('Aperçu de l’image'));
  await screen.findByText('Aperçu indisponible. Vérifiez le fichier.');
  expect(post).not.toHaveBeenCalled();
});
it('should_reject_an_injected_url_in_the_inbox', async () => {
  last = { ...message, attachment: { ...attachment, url: '//invalid.test' } };
  renderApp('/messages');
  await screen.findByText('Impossible de charger les conversations.');
  expect(document.querySelector('img[src],video[src]')).toBeNull();
});
