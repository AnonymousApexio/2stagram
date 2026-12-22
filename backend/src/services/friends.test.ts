import { it, expect } from 'vitest';
import { orderedPair, requirePending } from './friends.ts';
it('should_order_when_requester_is_higher', () => {
  expect(orderedPair(7, 3)).toEqual({
    lowUserId: 3,
    highUserId: 7,
    requesterId: 7,
  });
});
it('should_reject_when_actor_has_wrong_role', () => {
  const row = { ...orderedPair(7, 3), status: 'pending' as const };
  for (const [actor, action] of [
    [7, 'accept'],
    [7, 'decline'],
    [3, 'cancel'],
    [4, 'accept'],
  ] as const)
    expect(() => requirePending(row, actor, action)).toThrowError(
      expect.objectContaining({ code: 'FRIEND_REQUEST_NOT_FOUND' }),
    );
  expect(() =>
    requirePending({ ...row, status: 'accepted' }, 3, 'accept'),
  ).toThrow();
  expect(() => requirePending(undefined, 3, 'accept')).toThrow();
});
