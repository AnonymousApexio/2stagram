import type { createCollections } from '../repositories/post-collections.ts';
import type { Readable } from 'node:stream';
import type {
  PhotoEdits,
  Reshare,
  HashtagSearchResponse,
  HashtagTrendingResponse,
  CursorPosition,
  Post,
  PostComment,
  PublicationVisibility,
} from '@2stagram/shared';
import type { PublicationFailureDiagnostic } from '../lib/publication-diagnostics.ts';

export type Actor = { id: string; role: 'user' | 'moderator' | 'admin' };
export type InputFile = {
  buffer: Buffer;
  originalName: string;
  claimedMimeType: string;
  edits?: PhotoEdits;
  maxDimension?: number;
  maxBytes?: number;
};
export type ProcessedMedia = {
  buffer: Buffer;
  mimeType: 'image/webp' | 'video/mp4';
  extension: 'webp' | 'mp4';
  width: number | null;
  height: number | null;
};
export type StoredMedia = Omit<Post['media'], 'url'> & { key: string };
export type StoredPost = Omit<Post, 'media' | 'userId' | 'publishedAt'> & {
  user_id: string;
  createdAt: string;
  visibility: PublicationVisibility;
  media: StoredMedia;
};
export type FeedRecord =
  StoredPost | { id: number; createdAt: string; frame: Reshare };
export type NewStoredPost = Omit<StoredPost, 'id' | 'author'>;
export type StoredComment = PostComment;
export type CleanupJob = { key: string; notBefore: number };
export type CreationInput = {
  userId: string;
  key: string;
  fingerprint: string;
  now: number;
  expiresAt: number;
};
export type CreationClaim = CreationInput & { token: string; state: 'pending' };
export type CreationRecord =
  | CreationClaim
  | (Omit<CreationClaim, 'state'> & { state: 'completed'; postId: number });
export type ClaimResult =
  | { state: 'claimed'; claim: CreationClaim }
  | { state: 'busy' }
  | { state: 'conflict' }
  | { state: 'replay'; postId: number };
export type PageQuery = { after?: CursorPosition; limit: number };
export type FeedQuery = PageQuery & {
  viewerId: string | null;
  friendIds: string[];
  user_id?: string;
  hashtag?: string;
};

/** Synchronous SQLite adapter contract; mutations must be atomic and throw only before commit. */
export interface PublicationRepository {
  searchHashtags(
    query: FeedQuery,
    prefix: string,
  ): HashtagSearchResponse['items'];
  trending(now: Date, limit: number): HashtagTrendingResponse['items'];
  /**
   * Reads an account's saved publication visibility, defaulting to public
   * when the account has never changed this setting.
   * @param userId - Authenticated account identifier.
   * @returns The current trusted visibility; throws on storage failure.
   */
  getPublicationVisibility(userId: string): PublicationVisibility;
  /**
   * Updates account visibility without changing existing posts or versions.
   */
  updatePublicationVisibility(input: {
    userId: string;
    visibility: PublicationVisibility;
    updatedAt: string;
  }): void;
  /**
   * Reads an existing record.
   * @param id - Public post UUID.
   * @returns The trusted record or undefined; throws on storage failure.
   */
  find(id: number, viewerId: string): StoredPost | undefined;
  /**
   * Filters visibility before applying the descending keyset limit.
   * @param query - Viewer, accepted friends, optional author and page
   *   position.
   * @returns Ordered accessible records; throws on query failure.
   */
  list(query: FeedQuery): FeedRecord[];
  findFrame(id: number, viewer: string): Reshare | undefined;
  collections: ReturnType<typeof createCollections>;
  reshare(
    userId: number,
    source: number,
    key: string,
    caption?: string,
  ): { postId: number; replayed: boolean };
  /**
   * Reads one post ascending comment page.
   * @param postId - Authorized target post UUID.
   * @param query - Keyset position and requested row limit.
   * @returns Ordered comments; throws on query failure.
   */
  comments(postId: number, query: PageQuery): StoredComment[];
  /**
   * Atomically reserves or replays one actor-scoped idempotency key.
   * @param input - Actor, key, fingerprint and epoch-millisecond lifetime.
   * @returns Claimed, replay, busy or conflict; throws before commit on
   *   failure.
   */
  claimCreation(input: CreationInput): ClaimResult;
  refreshCreation?(
    claim: CreationClaim,
    now: number,
  ): CreationClaim | undefined;
  /**
   * Atomically inserts the post, completes the claim and removes staging.
   * @param claim - Reservation whose token must still be current.
   * @param post - New record referencing exclusively written media.
   * @returns Committed post, or false for lost ownership.
   */
  completeCreation(
    claim: CreationClaim,
    post: NewStoredPost,
  ): StoredPost | false;
  /**
   * Releases only a still-pending reservation owned by this token.
   * @param claim - Failed creation reservation.
   * @returns Nothing; completed or replaced claims remain intact. Throws
   *   before commit on failure.
   */
  releaseCreation(claim: CreationClaim): void;
  /**
   * Atomically compares owner/version and updates the record and cleanup
   *   journal.
   * @param post - New record with the incremented version.
   * @param expectedVersion - Required current version.
   * @param obsoleteKey - Replaced media to journal; removes new-media staging
   *   when supplied.
   * @returns True after commit or false on conflict; throws only before
   *   commit.
   */
  update(
    post: StoredPost,
    expectedVersion: number,
    obsoleteKey?: string,
  ): boolean;
  /**
   * Atomically removes the post and journals its media; retains replay
   *   history.
   * @param id - Owned post UUID.
   * @param user_id - Required stored owner.
   * @param expectedVersion - Required current version.
   * @returns True after commit or false on conflict; throws only before
   *   commit.
   */
  delete(id: number, user_id: string, expectedVersion: number): boolean;
  /**
   * Durably reserves a unique staging key before physical writing.
   * @param job - Media key and earliest eligible epoch-millisecond time.
   * @returns Nothing; duplicate keys must fail instead of overwriting an
   *   existing job.
   */
  queueCleanup(job: CleanupJob): void;
  /**
   * Reads bounded eligible cleanup jobs.
   * @param now - Current Unix epoch time in milliseconds.
   * @param limit - Maximum number of jobs to return.
   * @returns Eligible jobs; throws on query failure.
   */
  pendingCleanup(now: number, limit: number): CleanupJob[];
  /**
   * Removes a completed journal entry.
   * @param key - Server-generated media key.
   * @returns Nothing; throws if the journal update fails.
   */
  finishCleanup(key: string): void;
  /**
   * Checks whether any live record still references this media.
   * @param key - Server-generated media key.
   * @returns True for a live reference; throws on query failure.
   */
  isMediaReferenced(key: string): boolean;
}
export interface MediaStorage {
  /**
   * Exclusively writes and flushes media without overwriting existing files.
   * @param key - Server-generated UUID basename with an allowed extension.
   * @param data - Processed media bytes.
   * @param signal - Optional cancellation signal.
   * @returns Resolves after closing the handle; throws on I/O, collision or
   *   abort.
   */
  write(key: string, data: Buffer, signal?: AbortSignal): Promise<void>;
  /**
   * Removes a media object idempotently.
   * @param key - Validated server-generated media key.
   * @returns Resolves if removed or absent; throws for other filesystem
   *   errors.
   */
  remove(key: string): Promise<void>;
  /**
   * Opens an inclusive bounded media interval with automatic handle closure.
   * @param key - Server-generated media key.
   * @param range - Inclusive start/end byte positions.
   * @returns Owned readable stream; rejects invalid keys/ranges or filesystem
   *   errors.
   */
  open(key: string, range: { start: number; end: number }): Promise<Readable>;
}
export interface PublicationDependencies {
  repository: PublicationRepository;
  storage: MediaStorage;
  /**
   * Applies server-side byte validation and image normalization.
   * @param file - Original upload bytes and untrusted metadata.
   * @returns Processed bytes and metadata; rejects unsupported or invalid
   *   media.
   */
  processMedia(file: InputFile, signal?: AbortSignal): Promise<ProcessedMedia>;
  /**
   * Reads currently accepted friendships in both directions.
   * @param viewerId - Authenticated member identifier.
   * @returns Accepted member identifiers; rejects on dependency outage.
   */
  acceptedFriendIds(viewerId: string): Promise<string[]>;
  /**
   * Reads the trusted server clock.
   * @returns Current Date, converted to UTC or epoch milliseconds by its
   *   consumer.
   */
  now(): Date;
  /**
   * Generates a new random identifier.
   * @returns A UUID; production wiring supplies node:crypto randomUUID.
   */
  uuid(): string;
  /** Returns the positive integer post identifier assigned by the repository. */
  /**
   * Writes a structured error-level diagnostic.
   * @param event - Static failure code, private correlation resource and
   *   filtered cause.
   * @returns Nothing; may throw on sink failure, triggering the workflow
   *   fallback.
   */
  reportError(event: {
    code: string;
    resourceId: string;
    error: PublicationFailureDiagnostic;
  }): void;
}
export type ReadPostRequest = { actor: Actor | null; postId: unknown };
export type WritePostRequest = ReadPostRequest & { ifMatch?: string };
export type CreatePostRequest = {
  actor: Actor | null;
  input: unknown;
  file?: InputFile | null;
  idempotencyKey?: string;
  signal?: AbortSignal;
};
export type ReplacePostRequest = WritePostRequest & {
  file?: InputFile | null;
  signal?: AbortSignal;
};
