import { purgeExpiredReservations } from '../repositories/reservation-cleanup.ts';
import { randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';
import pino from 'pino';
import { processPublicationMedia } from '../lib/publication-media.ts';
import { createPublicationFileStorage } from '../repositories/publication-file-storage.ts';
import { createPublicationRepository } from '../repositories/publication-repository.ts';
import type { UserRepository } from '../repositories/user-repository.ts';
import type { PublicationRuntime } from '../routes/publications.ts';
import { createPublicationService } from './publications.ts';

/** Builds production adapters from the shared SQLite connection and session. */
export function createPublicationRuntime(options: {
  database: Database.Database;
  users: UserRepository;
  directory: string;
  allowedOrigins: string[];
  startCleanup?: boolean;
}): PublicationRuntime {
  const logger = pino({
    level: process.env.NODE_ENV === 'test' ? 'silent' : 'info',
  });
  const now = () => new Date();
  const { repository, acceptedFriendIds } = createPublicationRepository(
    options.database,
    now,
  );
  const dependencies = {
    repository,
    storage: createPublicationFileStorage(options.directory),
    processMedia: processPublicationMedia,
    acceptedFriendIds: async (id: string) => acceptedFriendIds(id),
    now,
    uuid: randomUUID,
    reportError: (
      event: Parameters<
        Parameters<typeof createPublicationService>[0]['reportError']
      >[0],
    ) => logger.error(event),
  };
  const service = createPublicationService(dependencies);
  if (options.startCleanup)
    startPublicationCleanup(async () => {
      await service.cleanup();
      purgeExpiredReservations(options.database, now());
    }, logger);
  return {
    dependencies,
    service,
    allowedOrigins: options.allowedOrigins,
    async resolveIdentity(request) {
      const id = request.session?.userId;
      if (!id) return null;
      const user = options.users.findById(id);
      if (!user || user.deletedAt !== null || options.users.hasActiveBan(id))
        return null;
      return { id: String(user.id), role: user.role };
    },
    async verifyCsrf(request) {
      return request.get('X-CSRF-Protection') === '1';
    },
  };
}

function startPublicationCleanup(
  cleanup: () => Promise<void>,
  logger: pino.Logger,
) {
  // Schedule the next attempt only after the previous run has completed.
  async function run() {
    try {
      await cleanup();
    } catch {
      logger.error({ code: 'PUBLICATION_CLEANUP_UNAVAILABLE' });
    } finally {
      setTimeout(() => {
        void run();
      }, 60_000).unref();
    }
  }
  void run();
}
