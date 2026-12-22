import {
  hashtagSearchResponseSchema,
  hashtagTrendingResponseSchema,
  postPageSchema,
} from '@2stagram/shared';
import { apiRequest } from './api-client';
import { checkedPost } from './post-service';

/** Returns matching tags visible to the signed-in member. */
export function searchTags(prefix: string) {
  return apiRequest('/hashtags/search?' + new URLSearchParams({ q: prefix }), {
    schema: hashtagSearchResponseSchema,
  });
}

/** Reads the most used tags on public posts in the last seven days. */
export function trendingTags() {
  return apiRequest('/hashtags/trending?limit=8', {
    schema: hashtagTrendingResponseSchema,
  });
}

/** Reads another page of posts for the selected tag, preserving the opaque cursor. */
export async function listTagPosts(name: string, cursor: string | null) {
  const params = new URLSearchParams({ limit: '20' });
  if (cursor) params.set('cursor', cursor);
  const page = await apiRequest(
    '/hashtags/' + encodeURIComponent(name) + '/posts?' + params,
    { schema: postPageSchema },
  );
  return { ...page, items: page.items.map(checkedPost) };
}
