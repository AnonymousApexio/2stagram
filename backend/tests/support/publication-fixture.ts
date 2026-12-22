import { Readable } from 'node:stream';
import { vi } from 'vitest';
import type {
  CreationRecord,
  PublicationDependencies,
  PublicationRepository,
  StoredPost,
  StoredComment,
  CleanupJob,
  InputFile,
} from '../../src/services/publication-types.ts';
import type { PublicationVisibility } from '@2stagram/shared';

export const POST_ID = 1;
export const OTHER_ID = 2;
export const OWNER = { id: '1', role: 'user' as const };
export const VIEWER = { id: '2', role: 'user' as const };
export const NOW = new Date('2026-09-10T12:00:00.000Z');
export const FILE: InputFile = {
  buffer: Buffer.from('test image'),
  originalName: 'photo.png',
  claimedMimeType: 'image/png',
};

export function post(overrides: Partial<StoredPost> = {}): StoredPost {
  return {
    id: POST_ID,
    user_id: OWNER.id,
    author: {
      id: Number(overrides.user_id ?? OWNER.id) || 3,
      username: overrides.user_id ?? 'alice',
      avatarUrl: null,
    },
    caption: 'Original',
    visibility: 'friends',
    createdAt: '2026-09-09T12:00:00.000Z',
    updatedAt: '2026-09-09T12:00:00.000Z',
    version: 1,
    media: {
      key: '11111111-1111-4111-8111-111111111111.webp',
      mimeType: 'image/webp',
      size: 3,
      width: 2,
      height: 2,
    },
    ...overrides,
  };
}

export function fixture() {
  const posts = new Map<number, StoredPost>();
  const comments: StoredComment[] = [];
  const files = new Map<string, Buffer>();
  const claims = new Map<string, CreationRecord>();
  const jobs = new Map<string, CleanupJob>();
  const friends = new Set<string>();
  const publicationVisibility = new Map<string, PublicationVisibility>();
  let now = NOW;
  let sequence = 0;
  let nextPostId = 100;
  const uuid = () =>
    `00000000-0000-4000-8000-${String(++sequence).padStart(12, '0')}`;
  const repository: PublicationRepository = {
    findFrame: vi.fn(() => undefined),
    collections: {
      save: vi.fn(),
      list: vi.fn(),
      mark: vi.fn((viewer, items) => items),
      edit: vi.fn(),
    },
    reshare: vi.fn(),
    searchHashtags: vi.fn(() => []),
    trending: vi.fn(() => []),
    getPublicationVisibility: vi.fn(
      (userId) => publicationVisibility.get(userId) ?? 'public',
    ),
    updatePublicationVisibility: vi.fn(({ userId, visibility }) => {
      publicationVisibility.set(userId, visibility);
    }),
    find: vi.fn((id) => {
      const value = posts.get(id);
      return (
        value && {
          ...value,
          visibility:
            publicationVisibility.get(value.user_id) ?? value.visibility,
        }
      );
    }),
    list: vi.fn((query) =>
      [...posts.values()]
        .filter(
          (p) =>
            (publicationVisibility.get(p.user_id) ?? p.visibility) ===
              'public' ||
            p.user_id === query.viewerId ||
            query.friendIds.includes(p.user_id),
        )
        .filter((p) => !query.user_id || p.user_id === query.user_id)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id - a.id)
        .filter(
          (p) =>
            !query.after ||
            p.createdAt < query.after.at ||
            (p.createdAt === query.after.at && p.id < query.after.id),
        )
        .slice(0, query.limit),
    ),
    comments: vi.fn((id, query) =>
      comments
        .filter((c) => c.postId === id)
        .sort(
          (a, b) =>
            a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id),
        )
        .filter(
          (c) =>
            !query.after ||
            c.createdAt > query.after.at ||
            (c.createdAt === query.after.at && c.id > query.after.id),
        )
        .slice(0, query.limit),
    ),
    claimCreation: vi.fn<PublicationRepository['claimCreation']>((input) => {
      const key = `${input.userId}:${input.key}`;
      const existing = claims.get(key);
      if (existing && existing.expiresAt > input.now) {
        if (existing.fingerprint !== input.fingerprint)
          return { state: 'conflict' };
        if (existing.state === 'pending') return { state: 'busy' };
        return { state: 'replay', postId: existing.postId };
      }
      const claim = { ...input, token: uuid(), state: 'pending' as const };
      claims.set(key, claim);
      return { state: 'claimed', claim };
    }),
    completeCreation: vi.fn((claim, input) => {
      const key = `${claim.userId}:${claim.key}`;
      if (claims.get(key)?.token !== claim.token) return false;
      const value = post({ ...input, id: ++nextPostId });
      posts.set(value.id, value);
      claims.set(key, { ...claim, state: 'completed', postId: value.id });
      jobs.delete(value.media.key);
      return value;
    }),
    releaseCreation: vi.fn((claim) => {
      const key = `${claim.userId}:${claim.key}`;
      if (
        claims.get(key)?.token === claim.token &&
        claims.get(key)?.state === 'pending'
      )
        claims.delete(key);
    }),
    update: vi.fn((value, version, obsoleteKey) => {
      const current = posts.get(value.id);
      if (
        !current ||
        current.version !== version ||
        current.user_id !== value.user_id
      )
        return false;
      posts.set(value.id, value);
      if (obsoleteKey) {
        jobs.set(obsoleteKey, { key: obsoleteKey, notBefore: 0 });
        jobs.delete(value.media.key);
      }
      return true;
    }),
    delete: vi.fn((id, user_id, version) => {
      const current = posts.get(id);
      if (
        !current ||
        current.user_id !== user_id ||
        current.version !== version
      )
        return false;
      posts.delete(id);
      jobs.set(current.media.key, { key: current.media.key, notBefore: 0 });
      return true;
    }),
    queueCleanup: vi.fn((job) => {
      jobs.set(job.key, job);
    }),
    pendingCleanup: vi.fn((time, limit) =>
      [...jobs.values()].filter((j) => j.notBefore <= time).slice(0, limit),
    ),
    finishCleanup: vi.fn((key) => {
      jobs.delete(key);
    }),
    isMediaReferenced: vi.fn((key) =>
      [...posts.values()].some((p) => p.media.key === key),
    ),
  };
  const storage = {
    write: vi.fn(async (key: string, buffer: Buffer, signal?: AbortSignal) => {
      signal?.throwIfAborted();
      files.set(key, buffer);
    }),
    remove: vi.fn(async (key: string) => {
      files.delete(key);
    }),
    open: vi.fn(async (key: string, range: { start: number; end: number }) => {
      const bytes = files.get(key);
      if (!bytes) throw new Error('missing storage object');
      return Readable.from(bytes.subarray(range.start, range.end + 1));
    }),
  };
  const processMedia = vi.fn<PublicationDependencies['processMedia']>(
    async (file) => ({
      buffer: file.buffer,
      mimeType: 'image/webp' as const,
      extension: 'webp' as const,
      width: 2,
      height: 2,
    }),
  );
  const dependencies: PublicationDependencies = {
    repository,
    storage,
    processMedia,
    now: () => now,
    uuid,
    acceptedFriendIds: vi.fn(async () => [...friends]),
    reportError: vi.fn(),
  };
  return {
    dependencies,
    repository,
    storage,
    processMedia,
    posts,
    comments,
    files,
    claims,
    jobs,
    friends,
    publicationVisibility,
    setNow: (value: Date) => {
      now = value;
    },
    seed: (value = post()) => {
      posts.set(value.id, value);
      files.set(value.media.key, Buffer.from('old'));
      return value;
    },
  };
}
