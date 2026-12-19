import { expect, it } from 'vitest';
import {
  hashtagParamsSchema,
  hashtagPostsQuerySchema,
  hashtagSearchQuerySchema,
  hashtagSearchResponseSchema,
  hashtagTrendingQuerySchema,
  hashtagTrendingResponseSchema,
} from './hashtags.js';

it('should_normalize_when_parsing_hashtag_inputs', () => {
  expect(hashtagParamsSchema.parse({ hashtag: 'E\u0301TÉ' })).toEqual({
    hashtag: 'été',
  });
  expect(hashtagSearchQuerySchema.parse({ q: '#ÉT' })).toEqual({
    q: 'ét',
    limit: 20,
  });
  expect(hashtagSearchQuerySchema.safeParse({ q: 'a\0b' }).success).toBe(false);
  expect(hashtagPostsQuerySchema.parse({ limit: '50' })).toEqual({ limit: 50 });
  expect(hashtagTrendingQuerySchema.safeParse({ cursor: 'x' }).success).toBe(
    false,
  );
});
it('should_validate_items_when_reading_hashtag_responses', () => {
  const items = [{ name: 'a'.repeat(100) }];
  expect(hashtagSearchResponseSchema.parse({ items })).toEqual({ items });
  expect(hashtagTrendingResponseSchema.safeParse({ items }).success).toBe(
    false,
  );
  expect(
    hashtagTrendingResponseSchema.parse({
      items: [{ name: 'été', postCount: 2 }],
    }).items,
  ).toHaveLength(1);
});
