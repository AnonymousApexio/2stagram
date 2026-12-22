import { open, constants } from 'node:fs/promises';
import { join } from 'node:path';
import { MAX_AVATAR_BYTES } from '@2stagram/shared';

/** Reads only a bounded server-generated WebP from private storage. */
export async function readAvatar(directory: string, key: string) {
  if (
    !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}\.webp$/.test(
      key,
    )
  )
    return;
  try {
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- UUID basename only, under the configured media root.
    const file = await open(
      join(directory, key),
      constants.O_RDONLY | constants.O_NOFOLLOW,
    );
    try {
      const stat = await file.stat();
      if (stat.isFile() && stat.size > 0 && stat.size <= MAX_AVATAR_BYTES)
        return await file.readFile();
    } finally {
      await file.close();
    }
  } catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT'))
      throw error;
  }
}
