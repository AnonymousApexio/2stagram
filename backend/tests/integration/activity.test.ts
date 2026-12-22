import { it, expect, afterEach, beforeEach } from 'vitest';
import {
  createTestDatabase,
  insertTwoUsers,
  insertValid,
} from './database-helpers.ts';
import { createCommentRepository } from '../../src/repositories/comments.ts';
import { createPostReactions } from '../../src/repositories/post-reactions.ts';
let db: ReturnType<typeof createTestDatabase>;
beforeEach(() => {
  db = createTestDatabase();
  insertTwoUsers(db);
  insertValid(db, 'posts');
  insertValid(db, 'media');
});
afterEach(() => db.close());
const a = { id: '1', role: 'user' } as const;
const b = { ...a, id: '2' };
const rows = () =>
  db
    .prepare(
      'select notification_type,actor_id,recipient_id,post_id,comment_id from notifications order by id',
    )
    .raw()
    .all();
it('should_emit_one_alert_when_a_comment_or_reply_is_replayed', () => {
  const thread = createCommentRepository(db);
  const first = thread.create(b, 1, { content: 'ok' }, 'key');
  thread.create(b, 1, { content: 'ok' }, 'key');
  const reply = thread.create(
    a,
    1,
    { content: 'merci', parentId: first.body.commentId },
    'answer',
  );
  thread.create(
    a,
    1,
    { content: 'merci', parentId: first.body.commentId },
    'answer',
  );
  thread.create(a, 1, { content: 'self' }, 'self');
  expect(rows()).toEqual([
    ['comment', 2, 1, null, first.body.commentId],
    ['reply', 1, 2, null, reply.body.commentId],
  ]);
});
it('should_not_duplicate_alerts_when_votes_are_repeated', () => {
  const posts = createPostReactions(db, () => new Date());
  const thread = createCommentRepository(db);
  insertValid(db, 'comments');
  posts.write(1, 1, 'like');
  for (const vote of ['dislike', 'like', 'like', null, 'like'] as const) {
    posts.write(2, 1, vote);
    thread.react(a, 1, vote);
  }
  expect(rows()).toEqual([
    ['like', 2, 1, 1, null],
    ['like', 1, 2, null, 1],
  ]);
});
it('should_rollback_a_vote_when_recording_its_alert_fails', () => {
  db.exec(
    "create trigger fail_alert before insert on notifications begin select raise(abort,'failed');end",
  );
  expect(() =>
    createPostReactions(db, () => new Date()).write(2, 1, 'like'),
  ).toThrow();
  expect(db.prepare('select * from post_reactions').all()).toEqual([]);
});
