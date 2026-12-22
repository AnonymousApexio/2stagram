import { it, expect } from 'vitest';
import {
  reshareInputSchema,
  feedPostSchema,
  postSchema,
  reshareResultSchema,
} from '../index.js';

it('should_require_media_when_reading_an_original', () => {
  const date = '2026-12-20T18:24:00.000Z';
  const base = {
    id: 3,
    userId: 2,
    author: { id: 2, username: 'test', avatarUrl: null },
    caption: null,
    publishedAt: date,
    updatedAt: date,
    version: 1,
    media: null,
  };
  const frame = {
    ...base,
    sourcePostId: 1,
    rootPostId: 1,
    source: null,
    root: null,
  };
  expect(feedPostSchema.parse(frame)).toEqual(frame);
  expect(feedPostSchema.safeParse(base).success).toBe(false);
  expect(postSchema.safeParse(frame).success).toBe(false);
  expect(reshareResultSchema.parse({ postId: 3 })).toEqual({ postId: 3 });
});
it('should_allow_an_optional_caption_when_resharing', () => {
  expect(reshareInputSchema.parse({ caption: '  test ' })).toEqual({
    caption: 'test',
  });
  expect(reshareInputSchema.parse({ caption: '   ' }).caption).toBeUndefined();
  for (const caption of [null, 'x'.repeat(2201)])
    expect(reshareInputSchema.safeParse({ caption }).success).toBe(false);
});
