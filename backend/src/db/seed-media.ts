import { lstat, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const SEED_ASSETS_DIRECTORY = fileURLToPath(
  new URL('./seed-assets/', import.meta.url),
);

const SEED_ASSET_FILES = [
  '01.webp',
  '02.webp',
  '03.webp',
  '04.webp',
  '05.webp',
  '06.webp',
  '07.webp',
  '08.webp',
  '09.webp',
  '10.webp',
  '11.webp',
  '12.webp',
  '13.webp',
  '14.webp',
  '15.webp',
  '16.webp',
  '17.webp',
  '18.webp',
  '19.webp',
  '20.webp',
  '21.webp',
] as const;

/** Ten post photos, one message attachment and ten user avatars. */
export const SEED_MEDIA_COUNT = SEED_ASSET_FILES.length;

/** A bundled seed image, named like the files of the media storage (#65). */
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
 * Loads the bundled CC0 / Public Domain WebP photographs for the seed.
 *
 * @returns {@link SEED_MEDIA_COUNT} WebP images with their dimensions.
 */
export async function createSeedMedia(): Promise<SeedMediaFile[]> {
  return Promise.all(
    SEED_ASSET_FILES.map(async (filename, index) => {
      const assetPath = join(SEED_ASSETS_DIRECTORY, filename);
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- Bundled CC0 seed asset with fixed filename.
      const data = await readFile(assetPath);
      const metadata = await sharp(data).metadata();
      return {
        key: seedMediaKey(index + 1),
        data,
        width: Number(metadata.width),
        height: Number(metadata.height),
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
