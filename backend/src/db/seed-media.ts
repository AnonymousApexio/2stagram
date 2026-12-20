import { lstat, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';

/** One image per seeded post, plus the message attachment. */
export const SEED_MEDIA_COUNT = 11;
const SIDE = 1080;

/** A generated image, named like the files of the media storage (#65). */
export interface SeedMediaFile {
  /** UUID name ending in `.webp`, the only form the storage accepts. */
  key: string;
  data: Buffer;
  width: number;
  height: number;
}

/**
 * Fixed UUID per image, so every seed run gives the same names.
 *
 * @param index - Image number, from 1.
 * @returns A storage key such as `00000000-0000-4000-8000-000000000001.webp`.
 */
function seedMediaKey(index: number): string {
  return `00000000-0000-4000-8000-${index.toString(16).padStart(12, '0')}.webp`;
}

/**
 * Plain-colour WebP images, a few hundred bytes each.
 *
 * @returns {@link SEED_MEDIA_COUNT} images with distinct colours.
 */
export async function createSeedMedia(): Promise<SeedMediaFile[]> {
  return Promise.all(
    [...Array(SEED_MEDIA_COUNT).keys()].map(async (index) => {
      const { data, info } = await sharp({
        create: {
          width: SIDE,
          height: SIDE,
          channels: 3,
          background: { r: (index * 67) % 256, g: 120, b: 200 - index * 10 },
        },
      })
        .webp()
        .toBuffer({ resolveWithObject: true });
      return {
        key: seedMediaKey(index + 1),
        data,
        width: info.width,
        height: info.height,
      };
    }),
  );
}

/**
 * Creates missing seed images and reuses identical files on retries.
 *
 * @param directory - Value of MEDIA_PATH, created if missing.
 * @param files - Images from {@link createSeedMedia}.
 * @throws If a key has different content or a filesystem operation fails.
 */
export async function writeSeedMedia(
  directory: string,
  files: readonly SeedMediaFile[],
): Promise<void> {
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- Directory from trusted configuration.
  await mkdir(directory, { recursive: true });
  for (const file of files) {
    const path = join(directory, file.key);
    try {
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- Fixed UUID names built above.
      await writeFile(path, file.data, { flag: 'wx', mode: 0o600 });
    } catch (error) {
      if (!(
        error instanceof Error &&
        'code' in error &&
        error.code === 'EEXIST'
      )) {
        throw error;
      }
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- Check the generated key before reading.
      const entry = await lstat(path);
      if (entry.isFile() && entry.size === file.data.length) {
        // eslint-disable-next-line security/detect-non-literal-fs-filename -- Regular file with the expected size.
        if ((await readFile(path)).equals(file.data)) continue;
      }
      throw new Error('Seed media conflict: ' + file.key, { cause: error });
    }
  }
}
