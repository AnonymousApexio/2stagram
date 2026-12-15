import { mkdir, open, unlink } from 'node:fs/promises';
import { constants } from 'node:fs';
import { join, resolve } from 'node:path';
import type { MediaStorage } from '../services/publication-types.ts';

/**
 * Creates private exclusive writes and bounded reads under one directory.
 * @param directory - Trusted media root, outside publicly served files.
 * @returns Storage methods that validate server-generated keys and own
 *   their file handles.
 * @throws Storage methods reject invalid keys/ranges and propagate
 *   filesystem or abort errors.
 */
export function createPublicationFileStorage(directory: string): MediaStorage {
  const root = resolve(directory);
  function pathFor(key: string): string {
    if (
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(webp|mp4|webm)$/.test(
        key,
      )
    ) {
      throw new Error('Invalid internal media key.');
    }
    return join(root, key);
  }
  return {
    async write(key, data, signal) {
      signal?.throwIfAborted();
      const path = pathFor(key);
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- Trusted configuration directory, no request path.
      await mkdir(root, { recursive: true });
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- Validated UUID basename; wx forbids overwrites.
      const handle = await open(path, 'wx', 0o600);
      try {
        await handle.writeFile(data, { signal });
        await handle.sync();
      } finally {
        await handle.close();
      }
    },
    async remove(key) {
      try {
        // eslint-disable-next-line security/detect-non-literal-fs-filename -- pathFor rejects separators, absolute paths and arbitrary extensions.
        await unlink(pathFor(key));
      } catch (error) {
        if (!(
          error instanceof Error &&
          'code' in error &&
          error.code === 'ENOENT'
        ))
          throw error;
      }
    },
    async open(key, range) {
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- Validated basename under the configured root, no symlink following.
      const handle = await open(
        pathFor(key),
        constants.O_RDONLY | constants.O_NOFOLLOW,
      );
      try {
        const stat = await handle.stat();
        if (
          !stat.isFile() ||
          !Number.isSafeInteger(range.start) ||
          !Number.isSafeInteger(range.end) ||
          range.start < 0 ||
          range.end < range.start ||
          range.end >= stat.size
        )
          throw new Error('Invalid stored media range.');
        return handle.createReadStream({
          start: range.start,
          end: range.end,
          autoClose: true,
        });
      } catch (error) {
        await handle.close();
        throw error;
      }
    },
  };
}
