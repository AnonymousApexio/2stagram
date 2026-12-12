import { faker } from '@faker-js/faker';
import {
  commentReactions,
  comments,
  hashtags,
  media,
  postHashtags,
  postReactions,
  posts,
  savedPosts,
  userSanctions,
  users,
} from '@2stagram/shared/db';
import type Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';

const SEED = 2026;
const REFERENCE_DATE = new Date('2026-01-01T00:00:00.000Z');
const USER_COUNT = 10;
const HASHTAG_NAMES = ['chat', 'voyage', 'cuisine', 'sport', 'été'];

/** Options of {@link seedDatabase}. */
export interface SeedOptions {
  /** Value of NODE_ENV; the seed only runs for `development`. */
  environment: string | undefined;
  /** argon2id hash shared by every seeded account. */
  passwordHash: string;
}

/**
 * Refuses to go further outside development.
 *
 * @param environment - Value of NODE_ENV.
 * @throws If the environment is not `development`.
 */
export function assertDevelopment(environment: string | undefined): void {
  if (environment !== 'development') {
    throw new Error('Le seed ne tourne qu’avec NODE_ENV=development.');
  }
}

function roleOf(index: number): (typeof users.$inferInsert)['role'] {
  if (index === 0) return 'admin';
  return index === 1 ? 'moderator' : 'user';
}

function buildUsers(passwordHash: string): (typeof users.$inferInsert)[] {
  const seededUsers: (typeof users.$inferInsert)[] = [];
  for (let index = 0; index < USER_COUNT; index += 1) {
    const word = faker.word
      .noun()
      .toLowerCase()
      .replace(/[^a-z]/g, '');
    const username = `${word.slice(0, 20)}_${index + 1}`;
    seededUsers.push({
      id: index + 1,
      username,
      email: `${username}@example.com`,
      passwordHash,
      bio: faker.lorem.sentence(),
      role: roleOf(index),
      groupInvitePolicy: index % 2 === 0 ? 'friends' : 'public',
      createdAt: faker.date.past({ years: 1 }).toISOString(),
    });
  }
  return seededUsers;
}

interface Publications {
  posts: (typeof posts.$inferInsert)[];
  media: (typeof media.$inferInsert)[];
  comments: (typeof comments.$inferInsert)[];
  postReactions: (typeof postReactions.$inferInsert)[];
  commentReactions: (typeof commentReactions.$inferInsert)[];
  savedPosts: (typeof savedPosts.$inferInsert)[];
  postHashtags: (typeof postHashtags.$inferInsert)[];
}

/** One original post with its photo per account, then one reshare. */
function buildPublications(): Publications {
  const at = () => faker.date.recent({ days: 30 }).toISOString();
  const result: Publications = {
    posts: [],
    media: [],
    comments: [],
    postReactions: [],
    commentReactions: [],
    savedPosts: [],
    postHashtags: [],
  };
  for (let userId = 1; userId <= USER_COUNT; userId += 1) {
    const postId = userId;
    const hashtagId = (userId % HASHTAG_NAMES.length) + 1;
    const path = `media/seed-${postId}.jpg`;
    const readerId = (userId % USER_COUNT) + 1;
    result.posts.push({
      id: postId,
      userId,
      caption: `${faker.lorem.sentence()} #${HASHTAG_NAMES[hashtagId - 1]}`,
      publishedAt: at(),
    });
    result.media.push({
      postId,
      mediaType: 'photo',
      fileFormat: 'jpg',
      sanitizedPath: path,
      displayPath: path,
      sizeBytes: faker.number.int({ min: 50_000, max: 2_000_000 }),
      width: 1080,
      height: 1080,
      createdAt: at(),
    });
    result.postHashtags.push({ postId, hashtagId });
    result.comments.push({
      id: postId,
      postId,
      userId: readerId,
      body: faker.lorem.sentence(),
      createdAt: at(),
    });
    result.postReactions.push({
      userId: readerId,
      postId,
      reactionType: userId % 4 === 0 ? 'dislike' : 'like',
      createdAt: at(),
    });
    result.commentReactions.push({
      userId,
      commentId: postId,
      reactionType: 'like',
      createdAt: at(),
    });
    result.savedPosts.push({ userId: readerId, postId, savedAt: at() });
  }
  result.posts.push({
    id: USER_COUNT + 1,
    userId: 2,
    caption: null,
    sourcePostId: 1,
    rootPostId: 1,
    publishedAt: at(),
  });
  return result;
}

/**
 * Fills an empty database with reproducible development data: the same
 * accounts on every run, thanks to a fixed seed and reference date.
 *
 * @param database - Migrated connection, without data.
 * @param options - Environment guard and shared password hash.
 * @throws If NODE_ENV is not `development`, or if a row breaks a constraint.
 */
export function seedDatabase(
  database: Database.Database,
  options: SeedOptions,
): void {
  assertDevelopment(options.environment);
  faker.seed(SEED);
  faker.setDefaultRefDate(REFERENCE_DATE);
  const seededUsers = buildUsers(options.passwordHash);
  const publications = buildPublications();
  const db = drizzle({ client: database });
  database.transaction(() => {
    db.insert(users).values(seededUsers).run();
    db.insert(userSanctions)
      .values({
        userId: 3,
        moderatorId: 2,
        sanctionType: 'warning',
        reason: 'Contenu signalé à plusieurs reprises.',
        createdAt: REFERENCE_DATE.toISOString(),
      })
      .run();
    db.insert(hashtags)
      .values(
        HASHTAG_NAMES.map((name, index) => ({
          id: index + 1,
          name,
          createdAt: REFERENCE_DATE.toISOString(),
        })),
      )
      .run();
    db.insert(posts).values(publications.posts).run();
    db.insert(media).values(publications.media).run();
    db.insert(postHashtags).values(publications.postHashtags).run();
    db.insert(comments).values(publications.comments).run();
    db.insert(postReactions).values(publications.postReactions).run();
    db.insert(commentReactions).values(publications.commentReactions).run();
    db.insert(savedPosts).values(publications.savedPosts).run();
  })();
}
