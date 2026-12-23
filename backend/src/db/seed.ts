import { faker } from '@faker-js/faker';
import {
  blocks,
  commentReactions,
  comments,
  conversationMembers,
  conversations,
  friendships,
  hashtags,
  media,
  messageAttachments,
  messages,
  notifications,
  postHashtags,
  postReactions,
  posts,
  reports,
  savedPosts,
  userSanctions,
  users,
} from '@2stagram/shared/db';
import type Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import {
  SEED_MEDIA_COUNT,
  createSeedMedia,
  writeSeedMedia,
} from './seed-media.ts';
import type { SeedMediaFile } from './seed-media.ts';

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
  /** Images from createSeedMedia(): 10 post photos, 1 attachment, 10 avatars. */
  mediaFiles: readonly SeedMediaFile[];
}

/** Columns of a seeded media row that come from its file. */
function fileColumns(file: SeedMediaFile) {
  return {
    mediaType: 'photo' as const,
    fileFormat: 'webp' as const,
    sizeBytes: file.data.length,
    width: file.width,
    height: file.height,
  };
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

function buildUsers(
  passwordHash: string,
  avatarFiles: readonly SeedMediaFile[],
): (typeof users.$inferInsert)[] {
  return avatarFiles.map((avatar, index) => {
    const word = faker.word
      .noun()
      .toLowerCase()
      .replace(/[^a-z]/g, '');
    const username = `${word.slice(0, 20)}_${index + 1}`;
    return {
      id: index + 1,
      username,
      email: `${username}@example.com`,
      passwordHash,
      bio: faker.lorem.sentence(),
      avatarPath: avatar.key,
      role: roleOf(index),
      groupInvitePolicy: index % 2 === 0 ? 'friends' : 'public',
      createdAt: faker.date.past({ years: 1 }).toISOString(),
    };
  });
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
function buildPublications(mediaFiles: readonly SeedMediaFile[]): Publications {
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
  for (const [index, file] of mediaFiles.entries()) {
    const userId = index + 1;
    const postId = userId;
    const hashtagId = (userId % HASHTAG_NAMES.length) + 1;
    const readerId = (userId % USER_COUNT) + 1;
    result.posts.push({
      id: postId,
      userId,
      caption: `${faker.lorem.sentence()} #${HASHTAG_NAMES[hashtagId - 1]}`,
      publishedAt: at(),
    });
    result.media.push({
      postId,
      ...fileColumns(file),
      sanitizedPath: file.key,
      displayPath: file.key,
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

/** Date `minutes` after the reference date, so messages stay in order. */
function minutesAfterReference(minutes: number): string {
  return new Date(REFERENCE_DATE.getTime() + minutes * 60_000).toISOString();
}

/**
 * Friends, one block, a private conversation and a group (docs/db §4.5,
 * §4.13, §4.14). Accounts 9 and 10 block each other and share nothing.
 */
function buildSocial(attachment: SeedMediaFile) {
  const at = minutesAfterReference;
  const conversationMessages = [
    { conversationId: 1, authorId: 1 },
    { conversationId: 1, authorId: 2 },
    { conversationId: 2, authorId: 3 },
    { conversationId: 2, authorId: 4 },
    { conversationId: 2, authorId: 5 },
  ].map((message, index) => ({
    id: index + 1,
    ...message,
    body: faker.lorem.sentence(),
    sentAt: at(index + 10),
  }));
  return {
    friendships: [
      {
        lowUserId: 1,
        highUserId: 2,
        requesterId: 1,
        status: 'accepted' as const,
      },
      {
        lowUserId: 2,
        highUserId: 3,
        requesterId: 3,
        status: 'accepted' as const,
      },
      {
        lowUserId: 3,
        highUserId: 5,
        requesterId: 5,
        status: 'accepted' as const,
      },
      {
        lowUserId: 1,
        highUserId: 4,
        requesterId: 4,
        status: 'pending' as const,
      },
    ].map((row): typeof friendships.$inferInsert => ({
      ...row,
      requestedAt: at(1),
    })),
    blocks: [{ blockerId: 9, blockedId: 10, createdAt: at(2) }],
    conversations: [
      { id: 1, name: null, isGroup: false, createdById: 1, createdAt: at(3) },
      {
        id: 2,
        name: 'Sortie photo',
        isGroup: true,
        createdById: 3,
        createdAt: at(4),
      },
    ],
    members: [
      { conversationId: 1, userId: 1, addedById: 1, lastReadAt: at(11) },
      { conversationId: 1, userId: 2, addedById: 1, lastReadAt: null },
      { conversationId: 2, userId: 3, addedById: 3, lastReadAt: null },
      { conversationId: 2, userId: 4, addedById: 3, lastReadAt: null },
      { conversationId: 2, userId: 5, addedById: 3, lastReadAt: null },
    ].map((row) => ({ ...row, addedAt: at(5) })),
    messages: conversationMessages,
    attachments: [
      {
        messageId: 2,
        ...fileColumns(attachment),
        filePath: attachment.key,
        createdAt: at(11),
      },
    ],
  };
}

/**
 * Three reports in each state, and the notifications that the seeded
 * actions would have sent (docs/db §4.15, §4.16). The warning of account 3
 * is sanction 1; moderation notifications carry no actor.
 */
function buildModeration() {
  const at = minutesAfterReference;
  const moderation = {
    status: 'resolved' as const,
    moderatorId: 2,
    resolvedAt: at(40),
  };
  return {
    reports: [
      {
        id: 1,
        reporterId: 4,
        targetType: 'post' as const,
        postId: 3,
        targetSnapshot: JSON.stringify({ postId: 3 }),
        reason: 'spam' as const,
        status: 'pending' as const,
        reportedAt: at(30),
      },
      {
        id: 2,
        reporterId: 5,
        targetType: 'comment' as const,
        commentId: 2,
        targetSnapshot: JSON.stringify({ commentId: 2 }),
        reason: 'harassment' as const,
        ...moderation,
        reportedAt: at(31),
      },
      {
        id: 3,
        reporterId: 6,
        targetType: 'user' as const,
        reportedUserId: 3,
        reason: 'other' as const,
        details: 'Usurpe le pseudo d’un autre compte.',
        ...moderation,
        status: 'dismissed' as const,
        reportedAt: at(32),
      },
    ],
    notifications: [
      {
        recipientId: 1,
        actorId: 2,
        notificationType: 'like' as const,
        postId: 1,
      },
      {
        recipientId: 1,
        actorId: 2,
        notificationType: 'comment' as const,
        commentId: 1,
      },
      {
        recipientId: 1,
        actorId: 4,
        notificationType: 'friend_request' as const,
      },
      {
        recipientId: 1,
        actorId: 2,
        notificationType: 'friend_accepted' as const,
      },
      {
        recipientId: 1,
        actorId: 2,
        notificationType: 'message' as const,
        messageId: 2,
      },
      {
        recipientId: 5,
        actorId: null,
        notificationType: 'moderation' as const,
        reportId: 2,
      },
      {
        recipientId: 3,
        actorId: null,
        notificationType: 'moderation' as const,
        sanctionId: 1,
      },
    ].map((row, index) => ({
      ...row,
      isRead: index < 2,
      createdAt: at(50 + index),
    })),
  };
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
  const attachment = options.mediaFiles.at(USER_COUNT);
  if (options.mediaFiles.length !== SEED_MEDIA_COUNT || !attachment) {
    throw new Error(`Le seed attend ${SEED_MEDIA_COUNT} médias générés.`);
  }
  faker.seed(SEED);
  faker.setDefaultRefDate(REFERENCE_DATE);
  const seededUsers = buildUsers(
    options.passwordHash,
    options.mediaFiles.slice(USER_COUNT + 1),
  );
  const publications = buildPublications(
    options.mediaFiles.slice(0, USER_COUNT),
  );
  const social = buildSocial(attachment);
  const moderation = buildModeration();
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
    db.insert(friendships).values(social.friendships).run();
    db.insert(blocks).values(social.blocks).run();
    db.insert(conversations).values(social.conversations).run();
    db.insert(conversationMembers).values(social.members).run();
    db.insert(messages).values(social.messages).run();
    db.insert(messageAttachments).values(social.attachments).run();
    db.insert(reports).values(moderation.reports).run();
    db.insert(notifications).values(moderation.notifications).run();
  })();
}

/** Options of {@link seedDevelopment}. */
export interface SeedRunOptions extends Omit<SeedOptions, 'mediaFiles'> {
  /** Directory the backend serves media from (MEDIA_PATH). */
  mediaDirectory: string;
}

/**
 * Full development seed: the images are written first, then the rows in a
 * single transaction. A failed write leaves the base untouched, so the seed
 * can simply be run again with the same images.
 *
 * @param database - Open and migrated connection.
 * @param options - Environment, password hash and media directory.
 * @throws Outside development, before anything is written.
 */
export async function seedDevelopment(
  database: Database.Database,
  options: SeedRunOptions,
): Promise<void> {
  assertDevelopment(options.environment);
  const mediaFiles = await createSeedMedia();
  await writeSeedMedia(options.mediaDirectory, mediaFiles);
  seedDatabase(database, {
    environment: options.environment,
    passwordHash: options.passwordHash,
    mediaFiles,
  });
}
