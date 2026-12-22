import { memberIdSchema, postPathIdSchema } from '@2stagram/shared';
import type { Post } from '@2stagram/shared';
import {
  createMissingPostError,
  PublicationError,
} from '../lib/publication-errors.ts';
import {
  parseExpectedPostVersion,
  requirePublicationActor,
  createStalePostVersionError,
} from '../lib/publication-guards.ts';
import type {
  PublicationDependencies,
  ReadPostRequest,
  StoredPost,
  WritePostRequest,
} from './publication-types.ts';

/**
 * Projects a trusted stored record without exposing its storage key.
 * @param post - Validated repository record.
 * @returns A fresh public DTO containing a protected media URL.
 */
export function serializePost(post: StoredPost): Post {
  return {
    id: post.id,
    userId: post.author.id,
    author: post.author,
    caption: post.caption || null,
    publishedAt: post.createdAt,
    updatedAt: post.updatedAt,
    version: post.version,
    media: {
      url: `/api/v1/posts/${post.id}/media`,
      mimeType: post.media.mimeType,
      size: post.media.size,
      width: post.media.width,
      height: post.media.height,
    },
  };
}

/**
 * Creates resource checks without caching friendship decisions.
 * @param dependencies - Repository and current accepted-friendship
 *   resolver.
 * @returns Read and ownership guards whose errors are documented below.
 */
export function createPublicationAccess(dependencies: PublicationDependencies) {
  /**
   * Reads accepted friendships for the current request.
   * @param viewerId - Authenticated member identifier.
   * @returns Validated accepted friend identifiers.
   * @throws PublicationError 503 if the dependency fails or returns invalid
   *   IDs.
   */
  async function friendIds(viewerId: string): Promise<string[]> {
    try {
      return (await dependencies.acceptedFriendIds(viewerId)).map((id) =>
        memberIdSchema.parse(id),
      );
    } catch (cause) {
      throw new PublicationError(
        503,
        'FRIENDSHIPS_UNAVAILABLE',
        'Vérification des amitiés indisponible.',
        { cause },
      );
    }
  }
  /**
   * Reads one post and checks its current visibility for the actor.
   * @param request - Actor and untrusted post identifier.
   * @returns The visible stored post.
   * @throws ZodError for identifiers, or PublicationError 401, 404 or 503.
   */
  async function visible(request: ReadPostRequest): Promise<StoredPost> {
    const actor = requirePublicationActor(request.actor);
    const id = postPathIdSchema.parse(request.postId);
    const post = dependencies.repository.find(id, actor.id);
    if (!post) throw createMissingPostError();
    if (post.user_id === actor.id || post.visibility === 'public') return post;
    if (!(await friendIds(actor.id)).includes(post.user_id))
      throw createMissingPostError();
    return post;
  }
  /**
   * Requires ownership of this post and the current version.
   * @param request - Actor, target identifier and raw If-Match header.
   * @returns The owned stored record for an atomic repository mutation.
   * @throws Read errors, 403 for ownership, 428/400 for headers or 412 for
   *   version.
   */
  async function writable(request: WritePostRequest): Promise<StoredPost> {
    const post = await visible(request);
    checkOwner(request, post.user_id, post.version);
    return post;
  }
  function checkOwner(
    request: WritePostRequest,
    owner: string,
    version: number,
  ) {
    if (owner !== request.actor?.id)
      throw new PublicationError(
        403,
        'FORBIDDEN',
        'Seul l’auteur peut modifier cette publication.',
      );
    if (parseExpectedPostVersion(request.ifMatch) !== version)
      throw createStalePostVersionError();
  }
  return { friendIds, visible, writable, checkOwner };
}
