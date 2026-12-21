import {
  mkdtemp,
  readFile,
  readdir,
  rm,
  stat,
  utimes,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { seedDevelopment } from '../../src/db/seed.ts';
import { createSeedMedia, SEED_MEDIA_COUNT } from '../../src/db/seed-media.ts';
import { createTestDatabase } from './database-helpers.ts';

const PASSWORD_HASH = '$argon2id$v=19$m=19456,t=2,p=1$test';

let directory: string;
let database: Database.Database;

const count = (table: string) =>
  database.prepare(`SELECT count(*) FROM ${table}`).pluck().get();

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), '2stagram-seed-run-'));
  database = createTestDatabase();
});

afterEach(async () => {
  database.close();
  await rm(directory, { recursive: true, force: true });
});

async function firstImage() {
  const [file] = await createSeedMedia();
  if (!file) throw new Error('Missing seed image');
  return file;
}

describe('seedDevelopment', () => {
  it.each([true, false])(
    'should_preserve_existing_content_when_a_seed_key_conflicts_%s',
    async (sameSize) => {
      const file = await firstImage();
      const path = join(directory, file.key);
      const original = Buffer.alloc(sameSize ? file.data.length : 8);
      await writeFile(path, original);
      await expect(
        seedDevelopment(database, {
          environment: 'development',
          passwordHash: PASSWORD_HASH,
          mediaDirectory: directory,
        }),
      ).rejects.toThrow('Seed media conflict');
      expect(await readFile(path)).toEqual(original);
      expect([count('users'), count('media')]).toEqual([0, 0]);
    },
  );

  it('should_reuse_identical_media_when_retrying_a_seed', async () => {
    const file = await firstImage();
    const path = join(directory, file.key);
    await writeFile(path, file.data);
    await utimes(path, 1000000000, 1000000000);
    const before = await stat(path);
    await seedDevelopment(database, {
      environment: 'development',
      passwordHash: PASSWORD_HASH,
      mediaDirectory: directory,
    });
    expect((await stat(path)).mtimeMs).toBe(before.mtimeMs);
    expect([count('users'), count('media')]).toEqual([10, 10]);
    expect(await readdir(directory)).toHaveLength(SEED_MEDIA_COUNT);
  });

  it('should_succeed_on_same_base_when_rerun_after_media_write_failure', async () => {
    // MEDIA_PATH pointing to a file: the directory cannot be created.
    const wrongPath = join(directory, 'fichier');
    await writeFile(wrongPath, '');
    await expect(
      seedDevelopment(database, {
        environment: 'development',
        passwordHash: PASSWORD_HASH,
        mediaDirectory: wrongPath,
      }),
    ).rejects.toThrow();
    expect([count('users'), count('media')]).toEqual([0, 0]);

    const mediaDirectory = join(directory, 'media');
    await seedDevelopment(database, {
      environment: 'development',
      passwordHash: PASSWORD_HASH,
      mediaDirectory,
    });
    expect([count('users'), count('media')]).toEqual([10, 10]);
    expect(await readdir(mediaDirectory)).toHaveLength(SEED_MEDIA_COUNT);
  });

  it('should_write_nothing_when_node_env_is_not_development', async () => {
    const mediaDirectory = join(directory, 'media');
    await expect(
      seedDevelopment(database, {
        environment: 'production',
        passwordHash: PASSWORD_HASH,
        mediaDirectory,
      }),
    ).rejects.toThrow('development');
    expect(await readdir(directory)).toEqual([]);
    expect(count('users')).toBe(0);
  });
});
