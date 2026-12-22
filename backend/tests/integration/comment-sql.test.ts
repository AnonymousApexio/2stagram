import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createCommentRepository } from '../../src/repositories/comments.ts';
import {
  createTestDatabase,
  insertTwoUsers,
  insertValid,
  VALID_AT,
} from './database-helpers.ts';

let db: ReturnType<typeof createTestDatabase>;
let store: ReturnType<typeof createCommentRepository>;
const viewer = { id: '1', role: 'user' as const };
beforeEach(() => {
  db = createTestDatabase();
  insertTwoUsers(db);
  insertValid(db, 'posts');
  insertValid(db, 'media');
  insertValid(db, 'comments');
  store = createCommentRepository(db);
});
afterEach(() => {
  vi.restoreAllMocks();
  db.close();
});

function replies(amount: number) {
  const insert = db.prepare(
    'INSERT INTO comments (post_id,user_id,parent_comment_id,body,created_at) VALUES (1,2,1,?,?)',
  );
  db.transaction(() => {
    for (let i = 0; i < amount; i++) insert.run('reply', VALID_AT);
  })();
}
function statements() {
  const spy = vi.spyOn(db, 'prepare');
  store.list(viewer, 1, { limit: 1 });
  const queries = spy.mock.calls
    .map(([query]) => query)
    .filter((query) => /^select/i.test(query));
  spy.mockRestore();
  return queries;
}
it('should_filter_deleted_posts_when_reading_roots_and_replies_in_sql', () => {
  replies(1);
  const reads = statements().filter(
    (query) => /from "comments"/i.test(query) && query.includes('"body"'),
  );
  expect(reads).toHaveLength(2);
  // Single-post fixture: post, viewer, root and limit can all bind to one.
  const replay = () =>
    reads.map(
      (query) =>
        db
          .prepare(query)
          .all(
            ...Array.from(query.matchAll(/\?/g), (match) =>
              query.slice(0, match.index).endsWith('"sanction_type" = ')
                ? 'ban'
                : 1,
            ),
          ).length,
    );
  expect(replay()).toEqual([1, 1]);
  db.prepare('update posts set deleted_at=?,deleted_by_id=1 where id=1').run(
    VALID_AT,
  );
  expect(replay()).toEqual([0, 0]);
  expect(
    db
      .prepare('select count(*) from comments where body is not null')
      .pluck()
      .get(),
  ).toBe(2);
  expect(() => store.list(viewer, 1, { limit: 1 })).toThrowError(
    expect.objectContaining({ status: 404 }),
  );
});
it('should_use_composite_lookup_and_zero_safe_totals_when_reading_votes', () => {
  const reads = statements().filter((query) =>
    query.includes('"comment_reactions"'),
  );
  expect(reads).toHaveLength(1);
  for (const sql of reads) {
    const plan = db
      .prepare<unknown[], { detail: string }>('EXPLAIN QUERY PLAN ' + sql)
      .all(...Array.from(sql.matchAll(/\?/g), () => 1))
      .map((row) => row.detail)
      .join(' ');
    expect(plan).toContain('idx_comment_reactions_comment_id');
    expect(plan).toContain('(user_id=? AND comment_id=?)');
    expect(db.prepare(sql).raw().all(1, '[1]')).toEqual([[1, 0, 0, null]]);
    db.prepare('update posts set deleted_at=?,deleted_by_id=1 where id=1').run(
      VALID_AT,
    );
    expect(db.prepare(sql).all(1, '[1]')).toEqual([]);
    expect(sql.match(/coalesce\s*\(\s*sum\s*\(/gi)).toHaveLength(2);
  }
});
it('should_keep_query_count_constant_when_replies_and_votes_grow', () => {
  const before = statements().length;
  replies(100);
  insertValid(db, 'comment_reactions');
  insertValid(db, 'comment_reactions', {
    user_id: 2,
    reaction_type: 'dislike',
  });
  insertValid(db, 'comment_reactions', { user_id: 2, comment_id: 2 });
  expect(statements()).toHaveLength(before);
  const root = store.list(viewer, 1, { limit: 1 }).items[0];
  expect(root).toMatchObject({
    likeCount: 1,
    dislikeCount: 1,
    myReaction: 'like',
  });
  expect(root?.replies[0]).toMatchObject({
    likeCount: 1,
    dislikeCount: 0,
    myReaction: null,
  });
  expect(root?.replies[99]).toMatchObject({
    likeCount: 0,
    dislikeCount: 0,
    myReaction: null,
  });
});
it('should_read_all_replies_when_a_thread_exceeds_sqlite_parameter_capacity', () => {
  replies(32767);
  insertValid(db, 'comment_reactions', { comment_id: 32768 });
  const page = store.list(viewer, 1, { limit: 1 });
  expect(page.nextCursor).toBeNull();
  const children = page.items[0]?.replies;
  expect(children).toHaveLength(32767);
  expect(children?.at(-1)).toMatchObject({
    commentId: 32768,
    likeCount: 1,
    dislikeCount: 0,
    myReaction: 'like',
  });
});

it('should_keep_reply_votes_separate_when_a_root_is_removed', () => {
  replies(1);
  const result = store.react(viewer, 2, 'dislike');
  expect(result).toEqual({
    likeCount: 0,
    dislikeCount: 1,
    myReaction: 'dislike',
  });
  expect(() => store.remove(viewer, 1)).toThrowError(
    expect.objectContaining({ status: 403 }),
  );
  store.remove({ id: '2', role: 'user' }, 1);
  const row = store.list(viewer, 1, { limit: 1 }).items[0];
  expect(row).toMatchObject({
    content: null,
    deleted: true,
    likeCount: 0,
    dislikeCount: 0,
    myReaction: null,
  });
  expect(row?.replies).toMatchObject([
    {
      commentId: 2,
      parentId: 1,
      content: 'reply',
      dislikeCount: 1,
      myReaction: 'dislike',
    },
  ]);
  db.prepare('update posts set deleted_at=?,deleted_by_id=1 where id=1').run(
    VALID_AT,
  );
  expect(() => store.react(viewer, 2, null)).toThrowError(
    expect.objectContaining({ status: 404 }),
  );
  expect(
    db
      .prepare(
        'select reaction_type from comment_reactions where user_id=1 and comment_id=2',
      )
      .pluck()
      .get(),
  ).toBe('dislike');
});
