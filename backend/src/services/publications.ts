import { parseReshare } from './reshares.ts';
import { createHash } from 'node:crypto';
import {
  collectionQuerySchema,
  postPathIdSchema,
  commentQuerySchema,
  createPostSchema,
  idempotencyKeySchema,
  patchPostSchema,
  publicationSettingSchema,
} from '@2stagram/shared';
import type { CreatePost, PublicationVisibility } from '@2stagram/shared';
import {
  PublicationError,
  createMissingPostError,
} from '../lib/publication-errors.ts';
import {
  requirePublicationActor,
  createStalePostVersionError,
} from '../lib/publication-guards.ts';
import { validateUpload } from '../lib/publication-media.ts';
import { resolveMediaRange } from '../lib/publication-range.ts';
import {
  createPublicationAccess,
  serializePost,
} from './publication-access.ts';
import { buildPage, postPage } from './publication-page.ts';
import { createHashtagReads, parseFeedFilters } from './hashtags.ts';
import { createPublicationStorageWorkflow } from './publication-storage-workflow.ts';
import type {
  Actor,
  CreatePostRequest,
  CreationClaim,
  InputFile,
  PublicationDependencies,
  ReadPostRequest,
  ReplacePostRequest,
  StoredMedia,
  StoredPost,
  WritePostRequest,
} from './publication-types.ts';

function requireFile(file: InputFile | null | undefined): InputFile {
  if (!file)
    throw new PublicationError(400, 'FILE_REQUIRED', 'Un fichier est requis.');
  validateUpload({
    fileCount: 1,
    fileSize: file.buffer.length,
    totalBytes: file.buffer.length,
  });
  return file;
}
/**
 * Creates publication operations with explicit persistence and security
 *   ports.
 * @param dependencies - Real adapters, trusted clock, UUID generator and
 *   diagnostic sink.
 * @returns One service instance to share between requests and cleanup;
 *   methods reject as documented.
 */
export function createPublicationService(
  dependencies: PublicationDependencies,
) {
  const access = createPublicationAccess(dependencies);
  const collections = dependencies.repository.collections;
  const media = createPublicationStorageWorkflow(dependencies);

  async function lostWrite(request: ReadPostRequest): Promise<never> {
    await access.visible(request);
    throw createStalePostVersionError();
  }

  /**
   * Reserves an idempotent creation and commits its post and media.
   * @param request - Actor, raw fields, one file, idempotency key and
   *   optional abort signal.
   * @returns The public post and isReplayed, true only for an existing
   *   completed creation.
   * @throws Validation, permission, media, abort or storage errors; 409 for
   *   conflicting reservations.
   */
  async function create(request: CreatePostRequest) {
    const actor = requirePublicationActor(request.actor);
    const input = createPostSchema.parse(request.input);
    const key = idempotencyKeySchema.parse(request.idempotencyKey);
    const file = requireFile(request.file);
    const now = dependencies.now();
    const visibility = dependencies.repository.getPublicationVisibility(
      actor.id,
    );
    request.signal?.throwIfAborted();
    const fingerprint = createHash('sha256')
      .update(JSON.stringify(input))
      .update('\0')
      .update(file.edits ? JSON.stringify(file.edits) + '\0' : '')
      .update(file.buffer)
      .digest('hex');
    const reservation = dependencies.repository.claimCreation({
      userId: actor.id,
      key,
      fingerprint,
      now: now.getTime(),
      expiresAt: now.getTime() + 86_400_000,
    });
    if (reservation.state === 'busy' || reservation.state === 'conflict')
      throw new PublicationError(
        409,
        'IDEMPOTENCY_CONFLICT',
        'Clé déjà utilisée ou publication en cours.',
      );
    if (reservation.state === 'replay') {
      const stored = dependencies.repository.find(reservation.postId, actor.id);
      if (!stored || stored.user_id !== actor.id)
        throw createMissingPostError();
      return { post: serializePost(stored), isReplayed: true };
    }
    return commitCreation(
      reservation.claim,
      { actor, input, file, now, visibility },
      request.signal,
    );
  }

  async function commitCreation(
    claim: CreationClaim,
    prepared: {
      actor: Actor;
      input: CreatePost;
      file: InputFile;
      now: Date;
      visibility: PublicationVisibility;
    },
    signal?: AbortSignal,
  ) {
    const { actor, input, file, now, visibility } = prepared;
    let storedMedia: StoredMedia | undefined;
    let committed: StoredPost;
    let activeClaim = claim;
    const lease = new AbortController();
    const signalForUpload = signal
      ? AbortSignal.any([signal, lease.signal])
      : lease.signal;
    const refresh = dependencies.repository.refreshCreation;
    const heartbeat =
      refresh &&
      setInterval(() => {
        try {
          const next = refresh(activeClaim, dependencies.now().getTime());
          if (!next)
            lease.abort(
              new PublicationError(
                409,
                'IDEMPOTENCY_CONFLICT',
                'Réservation perdue.',
              ),
            );
          else activeClaim = next;
        } catch (error) {
          lease.abort(error);
        }
      }, 10_000).unref();
    try {
      storedMedia = await media.store(file, signalForUpload);
      if (heartbeat) clearInterval(heartbeat);
      signalForUpload.throwIfAborted();
      const saved = dependencies.repository.completeCreation(activeClaim, {
        ...input,
        visibility,
        user_id: actor.id,
        createdAt: now.toISOString(),
        updatedAt: now.toISOString(),
        version: 1,
        media: storedMedia,
      });
      if (!saved)
        throw new PublicationError(
          409,
          'CREATION_CONFLICT',
          'Création concurrente.',
        );
      committed = saved;
    } catch (error) {
      if (heartbeat) clearInterval(heartbeat);
      if (storedMedia) await media.compensate(storedMedia.key);
      try {
        dependencies.repository.releaseCreation(activeClaim);
      } catch (releaseError) {
        media.report('CREATION_RELEASE_PENDING', claim.token, releaseError);
      }
      throw error;
    }
    media.release(committed.media.key);
    return { post: serializePost(committed), isReplayed: false };
  }

  /**
   * Lists posts after repository filtering by visibility.
   * @param request - Actor, raw query and optional hashtag path parameters.
   * @returns A descending keyset page; an empty result has no next cursor.
   * @throws On invalid input, access failure or database outage.
   */
  async function list(request: {
    actor: Actor | null;
    query: unknown;
    params?: unknown;
  }) {
    const actor = requirePublicationActor(request.actor);
    const { hashtag, ...query } = parseFeedFilters(
      request.params,
      request.query,
    );
    const friendIds = await access.friendIds(actor.id);
    const rows = dependencies.repository.list({
      viewerId: actor.id,
      hashtag,
      friendIds,
      user_id: query.userId === undefined ? undefined : String(query.userId),
      after: query.cursor,
      limit: query.limit + 1,
    });
    const page = postPage(rows, query.limit);
    return { ...page, items: collections.mark(actor.id, page.items) };
  }
  /**
   * Lists comments only after checking this post visibility.
   * @param request - Actor, target post and raw pagination query.
   * @returns An ascending keyset page of comments.
   * @throws Validation/access errors or repository errors.
   */
  async function listComments(request: ReadPostRequest & { query: unknown }) {
    const post = await access.visible(request);
    const query = commentQuerySchema.parse(request.query);
    return buildPage(
      dependencies.repository.comments(post.id, {
        after: query.cursor,
        limit: query.limit + 1,
      }),
      query.limit,
    );
  }
  /**
   * Reads a visible post.
   * @param request - Actor and untrusted post identifier.
   * @returns Public post data.
   * @throws Validation/access errors or repository errors.
   */
  async function detail(request: ReadPostRequest) {
    const actor = requirePublicationActor(request.actor);
    const frame = dependencies.repository.findFrame(
      postPathIdSchema.parse(request.postId),
      actor.id,
    );
    const post = frame ?? serializePost(await access.visible(request));
    return { post: collections.mark(actor.id, [post])[0] ?? post };
  }
  /**
   * Opens private media after checking the target post visibility.
   * @param request - Actor, post identifier and optional video Range header.
   * @returns An owned readable stream, safe MIME and resolved byte interval.
   * @throws Access errors, 416 for invalid ranges or filesystem failures.
   */
  async function readMedia(request: ReadPostRequest & { range?: string }) {
    const post = await access.visible(request);
    const range = resolveMediaRange(
      post.media.mimeType.startsWith('video/') ? request.range : undefined,
      post.media.size,
    );
    const stream = await dependencies.storage.open(post.media.key, range);
    return {
      stream,
      range,
      size: post.media.size,
      mimeType: post.media.mimeType,
      version: post.version,
    };
  }
  /**
   * Atomically modifies only submitted editable fields.
   * @param request - Actor, target, If-Match and raw JSON fields.
   * @returns The updated public post and incremented version.
   * @throws Validation/ownership errors, 412 for a lost update or repository
   *   failure.
   */
  async function patch(request: WritePostRequest & { input: unknown }) {
    const actor = requirePublicationActor(request.actor);
    const frame = dependencies.repository.findFrame(
      postPathIdSchema.parse(request.postId),
      actor.id,
    );
    if (frame) {
      access.checkOwner(request, String(frame.userId), frame.version);
      const { caption } = patchPostSchema.parse(request.input);
      if (
        !collections.edit(
          frame.id,
          frame.userId,
          frame.version,
          caption ?? null,
        )
      )
        throw createStalePostVersionError();
      return (await detail(request)).post;
    }
    const post = await access.writable(request);
    const input = patchPostSchema.parse(request.input);
    const now = dependencies.now();
    const changes = Object.fromEntries(
      Object.entries(input).filter(([, value]) => value !== undefined),
    );
    const next = {
      ...post,
      ...changes,
      updatedAt: now.toISOString(),
      version: post.version + 1,
    };
    if (!dependencies.repository.update(next, post.version))
      await lostWrite(request);
    return serializePost(next);
  }
  /**
   * Reads the authenticated account-wide visibility setting.
   * @param actor - Authenticated account or null.
   * @returns The saved visibility, public for accounts without a row.
   * @throws Authentication or storage failures.
   */
  function getPublicationSetting(actor: Actor | null) {
    const account = requirePublicationActor(actor);
    return {
      postVisibility: dependencies.repository.getPublicationVisibility(
        account.id,
      ),
    };
  }
  /**
   * Saves the account visibility used when reading its publications.
   * @param request - Authenticated account and untrusted setting body.
   * @returns The saved account setting.
   * @throws Validation, authentication or pre-commit storage failures.
   */
  function updatePublicationSetting(request: {
    actor: Actor | null;
    input: unknown;
  }) {
    const actor = requirePublicationActor(request.actor);
    const input = publicationSettingSchema.parse(request.input);
    dependencies.repository.updatePublicationVisibility({
      userId: actor.id,
      visibility: input.postVisibility,
      updatedAt: dependencies.now().toISOString(),
    });
    return input;
  }
  /**
   * Stages new media and atomically replaces the owned post reference.
   * @param request - Actor, target, If-Match, one file and optional abort
   *   signal.
   * @returns The updated public post; old-media cleanup may remain journaled.
   * @throws Validation, ownership, abort or storage errors; 412 for a lost
   *   update.
   */
  async function replace(request: ReplacePostRequest) {
    const post = await access.writable(request);
    const file = requireFile(request.file);
    const storedMedia = await media.store(file, request.signal);
    const next = {
      ...post,
      media: storedMedia,
      version: post.version + 1,
      updatedAt: dependencies.now().toISOString(),
    };
    try {
      request.signal?.throwIfAborted();
      if (!dependencies.repository.update(next, post.version, post.media.key))
        await lostWrite(request);
    } catch (error) {
      await media.compensate(storedMedia.key);
      throw error;
    }
    media.release(storedMedia.key);
    await media.cleanupKey(post.media.key);
    return serializePost(next);
  }
  /**
   * Atomically removes the owned post and journals its media for cleanup.
   * @param request - Actor, target identifier and If-Match header.
   * @returns Resolves after logical deletion; failed physical cleanup remains
   *   retryable.
   * @throws Access/version errors or repository failure before commit.
   */
  async function remove(request: WritePostRequest): Promise<void> {
    const actor = requirePublicationActor(request.actor);
    const frame = dependencies.repository.findFrame(
      postPathIdSchema.parse(request.postId),
      actor.id,
    );
    if (frame) {
      access.checkOwner(request, String(frame.userId), frame.version);
      if (!dependencies.repository.delete(frame.id, actor.id, frame.version))
        throw createStalePostVersionError();
      return;
    }
    const post = await access.writable(request);
    if (!dependencies.repository.delete(post.id, post.user_id, post.version))
      await lostWrite(request);
    await media.cleanupKey(post.media.key);
  }
  return {
    save(actor: Actor, id: unknown, enabled: boolean) {
      collections.save(actor.id, postPathIdSchema.parse(id), enabled);
    },
    collection(actor: Actor, kind: 'saved' | 'reposts', raw: unknown) {
      const { cursor, limit } = collectionQuerySchema.parse(raw);
      return collections.list(actor.id, kind, { after: cursor, limit });
    },
    reshare(actor: Actor, id: unknown, body: unknown, header: unknown) {
      const { source, key, caption } = parseReshare(id, body, header);
      return dependencies.repository.reshare(
        Number(actor.id),
        source,
        key,
        caption,
      );
    },
    ...createHashtagReads(dependencies, access.friendIds),
    create,
    list,
    detail,
    listComments,
    readMedia,
    patch,
    getPublicationSetting,
    updatePublicationSetting,
    replace,
    remove,
    authorizeWrite: access.writable,
    mediaWorkflow: media,
    cleanup: media.cleanup,
  };
}
