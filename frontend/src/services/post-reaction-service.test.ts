import { afterEach, expect, it, vi } from 'vitest';
import { setPostReaction } from './post-reaction-service';

afterEach(() => {
  vi.unstubAllGlobals();
});
it('should_repeat_the_same_put_or_delete_without_toggling_in_the_service', async () => {
  const api = vi.fn<typeof fetch>();
  vi.stubGlobal('fetch', api);
  for (const vote of ['like', 'like', 'dislike', null, null] as const) {
    const result = {
      likeCount: vote === 'like' ? 4 : 3,
      dislikeCount: vote === 'dislike' ? 8 : 7,
      myReaction: vote,
    };
    api.mockResolvedValueOnce(Response.json(result));
    expect(await setPostReaction(3, vote)).toEqual(result);
    const call = api.mock.calls.at(-1);
    expect(call?.[0]).toBe('/api/v1/posts/3/reaction');
    expect(call?.[1]?.method).toBe(vote ? 'PUT' : 'DELETE');
    expect(call?.[1]?.body).toBe(
      vote ? JSON.stringify({ reactionType: vote }) : undefined,
    );
    expect(call?.[1]?.headers).toMatchObject({ 'X-CSRF-Protection': '1' });
  }
  expect(api).toHaveBeenCalledTimes(5);
});
it('should_reject_a_response_that_does_not_confirm_the_selection', async () => {
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({ likeCount: 2, dislikeCount: 4, myReaction: null }),
      ),
  );
  await expect(setPostReaction(3, 'like')).rejects.toMatchObject({
    code: 'INVALID_RESPONSE',
  });
});
