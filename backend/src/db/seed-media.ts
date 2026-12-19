import { mkdir, writeFile } from 'node:fs/promises';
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
 * Writes the images into the media directory, under their keys.
 *
 * @param directory - Value of MEDIA_PATH, created if missing.
 * @param files - Images from {@link createSeedMedia}.
 */
export async function writeSeedMedia(
  directory: string,
  files: readonly SeedMediaFile[],
): Promise<void> {
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- Directory from trusted configuration.
  await mkdir(directory, { recursive: true });
  await Promise.all(
    files.map((file) =>
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- Fixed UUID names built above.
      writeFile(join(directory, file.key), file.data, { mode: 0o600 }),
    ),
  );
}
