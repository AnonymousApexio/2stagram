import { beforeAll, describe, expect, it } from 'vitest';
import { seedDatabase } from '../../src/db/seed.ts';
import { createSeedMedia } from '../../src/db/seed-media.ts';
import type { SeedMediaFile } from '../../src/db/seed-media.ts';
import { STORAGE_KEY, createTestDatabase } from './database-helpers.ts';

const PASSWORD_HASH = '$argon2id$v=19$m=19456,t=2,p=1$test';

let mediaFiles: SeedMediaFile[];

beforeAll(async () => {
  mediaFiles = await createSeedMedia();
});

function seedAndRead(): unknown[][] {
  const database = createTestDatabase();
  seedDatabase(database, {
    environment: 'development',
    passwordHash: PASSWORD_HASH,
    mediaFiles,
  });
  return [
    'users',
    'posts',
    'media',
    'comments',
    'post_reactions',
    'friendships',
    'blocks',
    'conversation_members',
    'messages',
    'message_attachments',
    'reports',
    'notifications',
  ].map((table) =>
    database.prepare(`SELECT * FROM ${table} ORDER BY 1, 2`).all(),
  );
}

describe('development seed', () => {
  it.each(['production', 'test', undefined])(
    'should_refuse_seed_when_node_env_is_not_development_%s',
    (environment) => {
      const database = createTestDatabase();
      expect(() =>
        seedDatabase(database, {
          environment,
          passwordHash: PASSWORD_HASH,
          mediaFiles,
        }),
      ).toThrow('development');
      expect(database.prepare('SELECT count(*) FROM users').pluck().get()).toBe(
        0,
      );
    },
  );

  it('should_produce_identical_data_when_seed_rerun', () => {
    const firstRun = seedAndRead();
    for (const rows of firstRun) {
      expect(rows.length).toBeGreaterThan(0);
    }
    expect(seedAndRead()).toEqual(firstRun);
  });

  it('should_report_no_row_from_foreign_key_check_when_seed_applied', () => {
    const database = createTestDatabase();
    seedDatabase(database, {
      environment: 'development',
      passwordHash: PASSWORD_HASH,
      mediaFiles,
    });
    expect(database.pragma('foreign_key_check')).toEqual([]);
  });

  it('should_point_every_media_row_to_a_generated_file_when_seed_applied', () => {
    const database = createTestDatabase();
    seedDatabase(database, {
      environment: 'development',
      passwordHash: PASSWORD_HASH,
      mediaFiles,
    });
    const sizes = new Map(
      mediaFiles.map((file) => [file.key, file.data.length]),
    );
    const rows = database
      .prepare(
        `SELECT sanitized_path AS key, display_path AS shown, file_format, size_bytes
         FROM media
         UNION ALL
         SELECT file_path, file_path, file_format, size_bytes
         FROM message_attachments`,
      )
      .all() as {
      key: string;
      shown: string;
      file_format: string;
      size_bytes: number;
    }[];
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      expect(row.key).toMatch(STORAGE_KEY);
      expect(row.shown).toBe(row.key);
      expect(row.file_format).toBe('webp');
      expect(row.size_bytes).toBe(sizes.get(row.key));
    }
    const avatars = database
      .prepare('SELECT avatar_path AS key FROM users ORDER BY id')
      .all() as { key: string | null }[];
    expect(avatars).toHaveLength(10);
    for (const avatar of avatars) {
      expect(avatar.key).toMatch(STORAGE_KEY);
      expect(sizes.has(avatar.key ?? '')).toBe(true);
    }
  });

  it('should_refuse_seed_when_media_files_are_missing', () => {
    const database = createTestDatabase();
    expect(() =>
      seedDatabase(database, {
        environment: 'development',
        passwordHash: PASSWORD_HASH,
        mediaFiles: mediaFiles.slice(1),
      }),
    ).toThrow('médias');
    expect(database.prepare('SELECT count(*) FROM users').pluck().get()).toBe(
      0,
    );
  });
});
