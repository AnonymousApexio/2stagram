import Database from 'better-sqlite3';
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  backupDatabase,
  DEFAULT_BACKUP_RETENTION,
  listBackups,
  parseRetentionCount,
  restoreDatabase,
  selectBackupFile,
} from '../../src/db/backup.ts';
import { migrateDatabase, openDatabase } from '../../src/lib/database.ts';
import { insertValid } from './database-helpers.ts';

const tempDirs: string[] = [];

function createTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), '2stagram-backup-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('SQLite backup and restore (docs/db §6.4)', () => {
  it('should_create_self_contained_backup_with_wal_changes_and_restore_after_loss', async () => {
    const dir = createTempDir();
    const databasePath = join(dir, '2stagram.db');
    const backupDirectory = join(dir, 'backups');

    // Populate a WAL database and keep an active writer open during backup.
    const liveDb = openDatabase(databasePath);
    try {
      migrateDatabase(liveDb);
      insertValid(liveDb, 'users', {
        id: 1,
        username: 'Alice',
        email: 'alice@example.org',
      });
      insertValid(liveDb, 'posts', {
        id: 10,
        user_id: 1,
        caption: 'Souvenir de Colmar',
      });

      const backup = await backupDatabase({
        databasePath,
        backupDirectory,
        now: new Date('2026-12-22T18:00:00.000Z'),
      });
      expect(backup.removedPaths).toEqual([]);
      expect(existsSync(backup.backupPath)).toBe(true);
      // Backup directory must contain only the single self-contained .db file.
      expect(readdirSync(backupDirectory)).toEqual([
        '2stagram-20261222-180000-000.db',
      ]);

      // Simulate total database loss + stale WAL/SHM remnants after closing.
      liveDb.close();
      writeFileSync(databasePath, 'corrupted-data');
      writeFileSync(`${databasePath}-wal`, 'stale-wal');
      writeFileSync(`${databasePath}-shm`, 'stale-shm');

      const restored = restoreDatabase({
        backupPath: backup.backupPath,
        databasePath,
      });
      expect(restored.databasePath).toBe(databasePath);
      expect(restored.restoredFrom).toBe(backup.backupPath);

      const reopened = openDatabase(databasePath);
      try {
        expect(
          reopened.prepare('SELECT id, username FROM users WHERE id = 1').get(),
        ).toEqual({ id: 1, username: 'Alice' });
        expect(
          reopened.prepare('SELECT id, caption FROM posts WHERE id = 10').get(),
        ).toEqual({ id: 10, caption: 'Souvenir de Colmar' });
        expect(reopened.pragma('foreign_key_check')).toEqual([]);
      } finally {
        reopened.close();
      }
    } finally {
      if (liveDb.open) liveDb.close();
    }
  });

  it('should_rotate_oldest_backups_and_preserve_unrelated_files', async () => {
    const dir = createTempDir();
    const databasePath = join(dir, '2stagram.db');
    const backupDirectory = join(dir, 'backups');
    const db = openDatabase(databasePath);
    migrateDatabase(db);
    db.close();

    expect(listBackups(backupDirectory)).toEqual([]);

    const dates = [
      '2026-12-19T03:00:00.000Z',
      '2026-12-20T03:00:00.000Z',
      '2026-12-21T03:00:00.000Z',
      '2026-12-22T03:00:00.000Z',
    ];
    let lastRemoved: string[] = [];
    for (const iso of dates) {
      const result = await backupDatabase({
        databasePath,
        backupDirectory,
        retentionCount: 2,
        now: new Date(iso),
      });
      lastRemoved = result.removedPaths;
    }
    writeFileSync(join(backupDirectory, 'notes.txt'), 'keep');
    await backupDatabase({
      databasePath,
      backupDirectory,
      retentionCount: 2,
      now: new Date('2026-12-23T03:00:00.000Z'),
    });

    expect(lastRemoved).toHaveLength(1);
    expect(listBackups(backupDirectory).map((p) => p.slice(-31))).toEqual([
      '2stagram-20261223-030000-000.db',
      '2stagram-20261222-030000-000.db',
    ]);
    expect(selectBackupFile(backupDirectory, '--latest')).toBe(
      join(backupDirectory, '2stagram-20261223-030000-000.db'),
    );
    expect(
      selectBackupFile(backupDirectory, '2stagram-20261222-030000-000.db'),
    ).toBe(join(backupDirectory, '2stagram-20261222-030000-000.db'));
    expect(() => selectBackupFile(backupDirectory, '../2stagram.db')).toThrow(
      'managed backup',
    );
    expect(() =>
      selectBackupFile(join(dir, 'empty-backups'), '--latest'),
    ).toThrow('No managed backup');
    expect(existsSync(join(backupDirectory, 'notes.txt'))).toBe(true);
  });

  it('should_reject_invalid_inputs_or_corrupted_backups_without_overwriting_target', async () => {
    const dir = createTempDir();
    const databasePath = join(dir, '2stagram.db');
    const backupDirectory = join(dir, 'backups');

    expect(parseRetentionCount(undefined)).toBe(DEFAULT_BACKUP_RETENTION);
    expect(parseRetentionCount('  ')).toBe(DEFAULT_BACKUP_RETENTION);
    expect(parseRetentionCount('14')).toBe(14);
    expect(() => parseRetentionCount('0')).toThrow('BACKUP_RETENTION');
    expect(() => parseRetentionCount('abc')).toThrow('BACKUP_RETENTION');

    await expect(
      backupDatabase({ databasePath, backupDirectory }),
    ).rejects.toThrow('Source database file does not exist.');
    await expect(
      backupDatabase({ databasePath: ':memory:', backupDirectory }),
    ).rejects.toThrow('Source database file does not exist.');

    const db = openDatabase(databasePath);
    migrateDatabase(db);
    insertValid(db, 'users', {
      id: 1,
      username: 'Bob',
      email: 'bob@example.org',
    });
    db.close();

    await expect(
      backupDatabase({ databasePath, backupDirectory, retentionCount: 0 }),
    ).rejects.toThrow('positive integer');

    // Missing backup file
    expect(() =>
      restoreDatabase({
        backupPath: join(dir, 'missing.db'),
        databasePath,
      }),
    ).toThrow('Backup file does not exist.');

    // Corrupted backup file must fail before touching the valid target database
    const badBackup = join(dir, 'bad.db');
    writeFileSync(badBackup, 'not a sqlite file');
    expect(() =>
      restoreDatabase({ backupPath: badBackup, databasePath }),
    ).toThrow();

    // Backup with foreign key violation must also be rejected
    const brokenFkBackup = join(dir, 'broken-fk.db');
    const fkDb = new Database(brokenFkBackup);
    try {
      fkDb.pragma('foreign_keys = OFF');
      fkDb.exec(
        'CREATE TABLE a (id INTEGER PRIMARY KEY); CREATE TABLE b (id INTEGER PRIMARY KEY, a_id INTEGER REFERENCES a(id)); INSERT INTO b VALUES (1, 999);',
      );
    } finally {
      fkDb.close();
    }
    expect(() =>
      restoreDatabase({ backupPath: brokenFkBackup, databasePath }),
    ).toThrow('foreign key');

    // Verify original target database was untouched
    const intact = openDatabase(databasePath);
    try {
      expect(
        intact.prepare('SELECT username FROM users WHERE id = 1').get(),
      ).toEqual({ username: 'Bob' });
    } finally {
      intact.close();
    }
  });
});
