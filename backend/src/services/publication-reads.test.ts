import { describe, expect, it } from 'vitest';
import { createPublicationService } from './publications.ts';
import {
  fixture,
  OWNER,
  post,
  POST_ID,
  VIEWER,
} from '../../tests/support/publication-fixture.ts';

describe('Publication pagination', () => {
  it('should_return_visible_posts_when_feed_contains_mixed_visibility', async () => {
    const f = fixture();
    f.seed(
      post({
        id: 1,
        user_id: 'stranger',
        visibility: 'public',
      }),
    );
    f.seed(post({ id: 2, user_id: VIEWER.id }));
    f.seed(post({ id: 3, user_id: OWNER.id }));
    f.seed(
      post({
        id: 4,
        user_id: 'stranger',
      }),
    );
    f.friends.add(OWNER.id);
    const result = await createPublicationService(f.dependencies).list({
      actor: VIEWER,
      query: {},
    });
    expect(result.items.map((p) => p.id)).toEqual([3, 2, 1]);
    expect(result.nextCursor).toBeNull();
  });
  it('should_return_empty_page_when_no_posts_are_visible', async () => {
    const f = fixture();
    f.seed();
    expect(
      await createPublicationService(f.dependencies).list({
        actor: VIEWER,
        query: {},
      }),
    ).toEqual({ items: [], nextCursor: null });
  });
  it('should_return_only_the_post_when_detail_is_requested', async () => {
    const f = fixture();
    f.seed();
    const result = await createPublicationService(f.dependencies).detail({
      actor: OWNER,
      postId: POST_ID,
    });
    expect(result.post.id).toBe(POST_ID);
    expect(result).not.toHaveProperty('comments');
    expect(f.repository.comments).not.toHaveBeenCalled();
  });
  it('should_return_comments_page_when_accessible_post_has_comments', async () => {
    const f = fixture();
    f.seed();
    f.comments.push(
      {
        id: 'c2',
        postId: POST_ID,
        user_id: VIEWER.id,
        content: 'second',
        parentId: null,
        createdAt: '2026-09-10T10:00:00.000Z',
        updatedAt: '2026-09-10T10:00:00.000Z',
      },
      {
        id: 'c1',
        postId: POST_ID,
        user_id: OWNER.id,
        content: 'first',
        parentId: null,
        createdAt: '2026-09-10T09:00:00.000Z',
        updatedAt: '2026-09-10T09:00:00.000Z',
      },
    );
    const service = createPublicationService(f.dependencies);
    const first = await service.listComments({
      actor: OWNER,
      postId: POST_ID,
      query: { limit: '1' },
    });
    expect(first.items.map((c) => c.id)).toEqual(['c1']);
    const second = await service.listComments({
      actor: OWNER,
      postId: POST_ID,
      query: { limit: '1', cursor: first.nextCursor },
    });
    expect(second.items.map((c) => c.id)).toEqual(['c2']);
    expect(second.nextCursor).toBeNull();
  });
  it('should_limit_results_when_collection_is_large', async () => {
    const f = fixture();
    for (let i = 0; i < 125; i++) f.seed(post({ id: i + 1 }));
    const result = await createPublicationService(f.dependencies).list({
      actor: OWNER,
      query: { limit: '50' },
    });
    expect(result.items).toHaveLength(50);
    expect(result.nextCursor).toBeTypeOf('string');
    expect(f.repository.list).toHaveBeenCalledWith(
      expect.objectContaining({ limit: 51 }),
    );
  });
  it('should_avoid_duplicates_when_posts_share_creation_time', async () => {
    const f = fixture();
    for (let i = 1; i <= 5; i++) f.seed(post({ id: i }));
    const service = createPublicationService(f.dependencies);
    const ids: number[] = [];
    let cursor: string | null = null;
    do {
      const result = await service.list({
        actor: OWNER,
        query: { limit: '2', ...(cursor ? { cursor } : {}) },
      });
      ids.push(...result.items.map((p) => p.id));
      cursor = result.nextCursor;
    } while (cursor);
    expect(ids).toHaveLength(5);
    expect(new Set(ids).size).toBe(5);
  });
  it('should_preserve_visibility_filter_when_author_filter_is_supplied', async () => {
    const f = fixture();
    f.seed();
    expect(
      await createPublicationService(f.dependencies).list({
        actor: VIEWER,
        query: { userId: OWNER.id },
      }),
    ).toEqual({ items: [], nextCursor: null });
  });
  it('should_hide_storage_details_when_post_is_serialized', async () => {
    const f = fixture();
    const original = f.seed();
    const result = await createPublicationService(f.dependencies).detail({
      actor: OWNER,
      postId: POST_ID,
    });
    expect(result.post.media).not.toBeNull();
    expect(result.post.media?.url).toBe(`/api/v1/posts/${POST_ID}/media`);
    expect(result.post.media).not.toHaveProperty('key');
    expect(JSON.stringify(result)).not.toContain(original.media.key);
  });
});
