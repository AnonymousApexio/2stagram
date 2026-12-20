import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileTypeFromBuffer } from 'file-type';
import sharp from 'sharp';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import {
  SEED_MEDIA_COUNT,
  createSeedMedia,
  writeSeedMedia,
} from '../../src/db/seed-media.ts';
import type { SeedMediaFile } from '../../src/db/seed-media.ts';
import { STORAGE_KEY } from './database-helpers.ts';

let files: SeedMediaFile[];
let directory: string | undefined;

beforeAll(async () => {
  files = await createSeedMedia();
});

afterEach(async () => {
  if (directory) await rm(directory, { recursive: true, force: true });
  directory = undefined;
});

describe('seed media', () => {
  it('should_propagate_write_errors_when_the_parent_is_missing', async () => {
    directory = await mkdtemp(join(tmpdir(), '2stagram-seed-'));
    const [file] = files;
    if (!file) throw new Error('Missing seed image');
    await expect(
      writeSeedMedia(directory, [{ ...file, key: join('missing', file.key) }]),
    ).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('should_name_every_file_like_the_media_storage_when_generated', () => {
    expect(files).toHaveLength(SEED_MEDIA_COUNT);
    for (const file of files) expect(file.key).toMatch(STORAGE_KEY);
    expect(new Set(files.map((file) => file.key)).size).toBe(files.length);
  });

  it('should_produce_real_webp_images_when_generated', async () => {
    for (const file of files) {
      expect((await fileTypeFromBuffer(file.data))?.mime).toBe('image/webp');
      const metadata = await sharp(file.data).metadata();
      expect([metadata.width, metadata.height]).toEqual([
        file.width,
        file.height,
      ]);
    }
  });

  it('should_produce_identical_files_when_generated_twice', async () => {
    expect(await createSeedMedia()).toEqual(files);
  });

  it('should_write_each_file_under_its_key_when_saved', async () => {
    directory = await mkdtemp(join(tmpdir(), '2stagram-seed-'));
    const target = join(directory, 'media');
    await writeSeedMedia(target, files);
    expect((await readdir(target)).sort()).toEqual(
      files.map((file) => file.key).sort(),
    );
    for (const file of files) {
      expect(await readFile(join(target, file.key))).toEqual(file.data);
    }
  });
});
