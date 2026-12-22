import {
  memberSearchQuerySchema,
  patchProfileSchema,
  profileParamsSchema,
  profilePostsQuerySchema,
  type MyProfile,
  type MemberSearchResponse,
  type PublicProfile,
} from '@2stagram/shared';
import { PublicationError } from '../lib/publication-errors.ts';
import type { createProfileRepository } from '../repositories/profile.ts';
import { createPublicationAccess } from './publication-access.ts';
import { postPage } from './publication-page.ts';
import type { Actor, PublicationDependencies } from './publication-types.ts';
import { createPublicationService } from './publications.ts';

function missing() {
  return new PublicationError(404, 'USER_NOT_FOUND', 'Compte inexistant');
}

/**
 * Applies account visibility and shares feed and setting behavior with posts.
 * @param profiles - Account projections and transactional profile updates.
 * @param dependencies - Authenticated publication adapters.
 * @param publications - Existing publication service.
 * @returns Profile readers, search and owner update.
 */
export function createProfileService(
  profiles: ReturnType<typeof createProfileRepository>,
  dependencies: PublicationDependencies,
  publications = createPublicationService(dependencies),
) {
  const access = createPublicationAccess(dependencies);
  async function profile(
    actor: Actor | null,
    params: unknown,
    input: unknown,
  ): Promise<PublicProfile> {
    const { username } = profileParamsSchema.parse(params);
    const { limit, cursor } = profilePostsQuerySchema.parse(input);
    const friendIds = actor ? await access.friendIds(actor.id) : [];
    const account = profiles.find(username, actor ? Number(actor.id) : null);
    if (!account) throw missing();
    const rows = dependencies.repository.list({
      viewerId: actor?.id ?? null,
      friendIds,
      user_id: String(account.id),
      after: cursor,
      limit: limit + 1,
    });
    const { items, nextCursor } = postPage(rows, limit);
    return {
      ...account,
      friendsCount: profiles.friendsCount(account.id),
      posts: items,
      nextCursor,
    };
  }
  function search(actor: Actor, input: unknown): MemberSearchResponse {
    const query = memberSearchQuerySchema.parse(input);
    const rows = profiles.search(Number(actor.id), query);
    const items = rows.slice(0, query.limit);
    const last = items.at(-1);
    return {
      items,
      nextCursor:
        rows.length > query.limit && last
          ? last.username + '|' + last.id
          : null,
    };
  }
  function mine(actor: Actor): MyProfile {
    const account = profiles.mine(Number(actor.id));
    if (!account) throw missing();
    return account;
  }
  function update(actor: Actor, input: unknown): MyProfile {
    const patch = patchProfileSchema.parse(input);
    const account = profiles.update(Number(actor.id), patch, (postVisibility) =>
      publications.updatePublicationSetting({
        actor,
        input: { postVisibility },
      }),
    );
    if (!account) throw missing();
    return account;
  }
  return { profile, search, mine, update };
}
