import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  getPost,
  listPosts,
  createPost,
  updateCaption,
  replaceMedia,
  deletePost,
  getPublicationSettings,
  setVisibility,
} from './post-service';

const fetchMock = vi.fn<typeof fetch>();
const post = {
  id: 12,
  userId: 2,
  author: { id: 2, username: 'Alice', avatarUrl: null },
  caption: null,
  publishedAt: '2026-12-19T13:00:00.000Z',
  updatedAt: '2026-12-19T13:00:00.000Z',
  version: 1,
  media: {
    url: '/api/v1/posts/12/media',
    size: 128,
    mimeType: 'image/webp',
    width: 16,
    height: 16,
  },
};
const photo = new File(['photo'], 'bleu.png', { type: 'image/png' });
beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

it('should_preserve_an_opaque_cursor_when_reading_a_members_posts', async () => {
  const cursor = 'date%7C12';
  fetchMock.mockResolvedValueOnce(
    Response.json({ items: [post], nextCursor: null }),
  );
  expect((await listPosts(cursor, 2)).items).toEqual([post]);
  expect(fetchMock.mock.calls[0]?.[0]).toBe(
    '/api/v1/posts?limit=20&cursor=date%257C12&userId=2',
  );
  fetchMock.mockResolvedValueOnce(
    Response.json({ items: [], nextCursor: null }),
  );
  await listPosts();
  expect(fetchMock.mock.calls[1]?.[0]).toBe('/api/v1/posts?limit=20');
});

it('should_only_display_the_media_of_the_requested_post', async () => {
  fetchMock.mockResolvedValueOnce(Response.json({ post }));
  expect(await getPost(12)).toEqual(post);
  fetchMock.mockResolvedValueOnce(
    Response.json({
      post: {
        ...post,
        media: { ...post.media, url: '/api/v1/posts/42/media' },
      },
    }),
  );
  await expect(getPost(12)).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
});

it.each(['', ' Une légende '])(
  'should_submit_one_file_when_caption_is_%s',
  async (caption) => {
    fetchMock.mockResolvedValueOnce(Response.json(post, { status: 201 }));
    await createPost(photo, caption, 'key-1');
    const init = fetchMock.mock.calls[0]?.[1];
    expect(init?.headers).toMatchObject({
      'Idempotency-Key': 'key-1',
      'X-CSRF-Protection': '1',
    });
    expect(init?.headers).not.toHaveProperty('Content-Type');
    const body = init?.body;
    if (!(body instanceof FormData)) throw new Error('Expected multipart body');
    expect(body.get('caption')).toBe(caption.trim() || null);
    expect(body.getAll('file')).toHaveLength(1);
  },
);

it('should_write_each_revision_with_its_current_version', async () => {
  fetchMock
    .mockResolvedValueOnce(Response.json({ ...post, version: 2 }))
    .mockResolvedValueOnce(Response.json({ ...post, version: 3 }))
    .mockResolvedValueOnce(new Response(null, { status: 204 }));
  const updated = await replaceMedia(post.id, post.version, photo);
  const cleared = await updateCaption(post.id, updated.version, null);
  await deletePost(post.id, cleared.version);
  expect(
    fetchMock.mock.calls.map(([url, init]) => [
      url,
      init?.method,
      new Headers(init?.headers).get('If-Match'),
    ]),
  ).toEqual([
    ['/api/v1/posts/12/media', 'PUT', '"1"'],
    ['/api/v1/posts/12', 'PATCH', '"2"'],
    ['/api/v1/posts/12', 'DELETE', '"3"'],
  ]);
  expect(fetchMock.mock.calls[1]?.[1]?.body).toBe('{"caption":null}');
});

it('should_apply_the_setting_to_the_account', async () => {
  fetchMock
    .mockResolvedValueOnce(Response.json({ postVisibility: 'public' }))
    .mockResolvedValueOnce(Response.json({ postVisibility: 'friends' }));
  expect((await getPublicationSettings()).postVisibility).toBe('public');
  expect((await setVisibility('friends')).postVisibility).toBe('friends');
  expect(fetchMock.mock.calls[1]?.[0]).toBe(
    '/api/v1/users/me/publication-settings',
  );
  expect(fetchMock.mock.calls[1]?.[1]?.body).toBe(
    '{"postVisibility":"friends"}',
  );
});
