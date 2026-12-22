import { describePublicationFailure } from '../lib/publication-diagnostics.ts';
import type {
  InputFile,
  PublicationDependencies,
  StoredMedia,
} from './publication-types.ts';

/**
 * Coordinates durable cleanup entries and this instance active writes.
 * @param dependencies - Storage, journal repository, trusted clock and
 *   error reporter.
 * @returns Media staging, compensation and retry operations for one backend
 *   instance.
 */
export function createPublicationStorageWorkflow(
  dependencies: PublicationDependencies,
) {
  const active = new Set<string>();
  /**
   * Reports filtered diagnostics and falls back to structured stderr output.
   * @param code - Static operation failure code.
   * @param resourceId - Server-generated media key or creation claim token
   *   for correlation.
   * @param error - Original failure; arbitrary text is discarded.
   * @returns Normally after primary or fallback reporting.
   * @throws If the fallback stderr stream itself cannot accept a write.
   */
  function report(code: string, resourceId: string, error: unknown): void {
    const event = {
      code,
      resourceId,
      error: describePublicationFailure(error),
    };
    try {
      dependencies.reportError(event);
    } catch {
      // Keep the durable retry and emit a filtered fallback if the primary sink fails.
      process.stderr.write(
        JSON.stringify({
          level: 50,
          code: 'PUBLICATION_LOGGING_FAILED',
          event,
        }) + '\n',
      );
    }
  }
  /**
   * Removes an unreferenced, inactive object and its journal entry.
   * @param key - Server-generated media key.
   * @returns Resolves after removal or filtered reporting; failures keep
   *   their journal entry.
   */
  async function cleanupKey(key: string): Promise<void> {
    try {
      if (active.has(key) || dependencies.repository.isMediaReferenced(key))
        return;
      await dependencies.storage.remove(key);
      dependencies.repository.finishCleanup(key);
    } catch (error) {
      report('MEDIA_CLEANUP_PENDING', key, error);
    }
  }
  /**
   * Journals a media name before its exclusive physical write.
   * @param file - Validated upload to process.
   * @param signal - Optional client cancellation signal.
   * @returns Stored metadata; the key stays active until release or
   *   compensation.
   * @throws Processing, abort, journal or storage errors, retaining retryable
   *   cleanup.
   */
  async function store(
    file: InputFile,
    signal?: AbortSignal,
  ): Promise<StoredMedia> {
    signal?.throwIfAborted();
    const result = await dependencies.processMedia(file, signal);
    signal?.throwIfAborted();
    const key = `${dependencies.uuid()}.${result.extension}`;
    dependencies.repository.queueCleanup({
      key,
      notBefore: dependencies.now().getTime() + 3_600_000,
    });
    active.add(key);
    try {
      await dependencies.storage.write(key, result.buffer, signal);
      signal?.throwIfAborted();
      return {
        key,
        mimeType: result.mimeType,
        size: result.buffer.length,
        width: result.width,
        height: result.height,
      };
    } catch (error) {
      active.delete(key);
      if (
        error instanceof Error &&
        'code' in error &&
        error.code === 'EEXIST'
      ) {
        dependencies.repository.finishCleanup(key); // The exclusive writer never owned this existing file.
      } else {
        await cleanupKey(key);
      }
      throw error;
    }
  }
  /**
   * Releases this instance active-write guard after commit.
   * @param key - Server-generated committed media key.
   * @returns Nothing; repeated release is harmless.
   */
  function release(key: string): void {
    active.delete(key);
  }
  /**
   * Releases staging ownership and tries to remove uncommitted media.
   * @param key - Server-generated staged media key.
   * @returns Resolves after cleanup or a journaled retry.
   */
  async function compensate(key: string): Promise<void> {
    release(key);
    await cleanupKey(key);
  }
  /**
   * Retries at most fifty eligible journal entries using the server clock.
   * @returns Resolves after attempting each eligible entry.
   * @throws If reading the persistent cleanup queue fails.
   */
  async function cleanup(): Promise<void> {
    for (const job of dependencies.repository.pendingCleanup(
      dependencies.now().getTime(),
      50,
    ))
      await cleanupKey(job.key);
  }
  return { store, release, compensate, cleanupKey, cleanup, report };
}
