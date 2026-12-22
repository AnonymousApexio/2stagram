import Database from 'better-sqlite3';
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  renameSync,
  rmSync,
} from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { migrateDatabase, openDatabase } from '../lib/database.ts';

const BACKUP_FILE_PATTERN = /^2stagram-\d{8}-\d{6}-\d{3}\.db$/;

/** Default number of daily database backups kept during rotation. */
export const DEFAULT_BACKUP_RETENTION = 7;

/** Options for {@link backupDatabase}. */
export interface BackupOptions {
  /** Path to the source SQLite database file. */
  databasePath: string;
  /** Directory receiving self-contained backup files. */
  backupDirectory: string;
  /** Maximum number of backups to keep (defaults to 7). */
  retentionCount?: number;
  /** Timestamp used to name the backup file (defaults to current UTC time). */
  now?: Date;
}

/** Result of a verified SQLite backup and retention pass. */
export interface BackupResult {
  backupPath: string;
  removedPaths: string[];
}

/** Options for {@link restoreDatabase}. */
export interface RestoreOptions {
  /** Path to the backup file to restore from. */
  backupPath: string;
  /** Target SQLite database path to replace. */
  databasePath: string;
}

/** Result of a verified SQLite database restoration. */
export interface RestoreResult {
  databasePath: string;
  restoredFrom: string;
}

function pad(value: number, width = 2): string {
  return String(value).padStart(width, '0');
}

function formatBackupName(date: Date): string {
  return (
    '2stagram-' +
    `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}-` +
    `${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}-` +
    `${pad(date.getUTCMilliseconds(), 3)}.db`
  );
}

function verifySqliteFile(filePath: string): void {
  const check = new Database(filePath, { fileMustExist: true });
  try {
    check.pragma('journal_mode = DELETE');
    const integrity = check.pragma('integrity_check', { simple: true });
    if (integrity !== 'ok') {
      throw new Error(`SQLite integrity check failed: ${String(integrity)}`);
    }
    const fkIssues = check.pragma('foreign_key_check') as unknown[];
    if (fkIssues.length > 0) {
      throw new Error('SQLite foreign key check failed.');
    }
  } finally {
    check.close();
  }
}

/**
 * Parses a retention count from an environment variable or CLI value.
 *
 * @param raw - Optional positive integer string; defaults to 7 when empty.
 * @returns Validated positive integer retention count.
 * @throws If the value is not a positive integer.
 */
export function parseRetentionCount(raw?: string): number {
  const trimmed = raw?.trim();
  if (!trimmed) return DEFAULT_BACKUP_RETENTION;
  if (!/^[1-9]\d*$/.test(trimmed)) {
    throw new Error('BACKUP_RETENTION must be a positive integer.');
  }
  return Number(trimmed);
}

/**
 * Lists managed SQLite backup files in a directory, sorted newest first.
 *
 * @param backupDirectory - Directory containing backup files.
 * @returns Absolute paths of matching `2stagram-*.db` backup files.
 */
export function listBackups(backupDirectory: string): string[] {
  const root = resolve(backupDirectory);
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- Operator-configured backup directory.
  if (!existsSync(root)) return [];
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- Operator-configured backup directory.
  return readdirSync(root)
    .filter((name) => BACKUP_FILE_PATTERN.test(name))
    .sort((left, right) => right.localeCompare(left))
    .map((name) => join(root, name));
}

/**
 * Resolves a CLI selector (`--latest`, filename or path inside `backupDirectory`)
 * against the whitelist of managed backups returned by {@link listBackups}.
 *
 * @param backupDirectory - Managed backup directory.
 * @param selector - `--latest`, backup filename or path inside `backupDirectory`.
 * @returns Trusted absolute backup path from `backupDirectory`.
 * @throws If no matching managed backup exists inside `backupDirectory`.
 */
export function selectBackupFile(
  backupDirectory: string,
  selector: string,
): string {
  const backups = listBackups(backupDirectory);
  if (selector === '--latest') {
    const latest = backups[0];
    if (!latest) {
      throw new Error('No managed backup available in backup directory.');
    }
    return latest;
  }
  const match = backups.find(
    (entry) => basename(entry) === selector || entry === selector,
  );
  if (!match) {
    throw new Error('Backup file must be an existing managed backup.');
  }
  return match;
}

/**
 * Creates a self-contained SQLite backup with `db.backup()` (docs/db §6.4),
 * verifies its integrity and rotates older backups beyond the retention limit.
 *
 * @param options - Source database path, destination directory and retention.
 * @returns Created backup path and paths deleted during rotation.
 * @throws If the source database is missing, retention is invalid or backup verification fails.
 */
export async function backupDatabase(
  options: BackupOptions,
): Promise<BackupResult> {
  const retention = options.retentionCount ?? DEFAULT_BACKUP_RETENTION;
  if (!Number.isInteger(retention) || retention < 1) {
    throw new Error('Backup retention must be a positive integer.');
  }
  const sourcePath = resolve(options.databasePath);
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- Operator-configured database path.
  if (options.databasePath === ':memory:' || !existsSync(sourcePath)) {
    throw new Error('Source database file does not exist.');
  }
  const backupRoot = resolve(options.backupDirectory);
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- Operator-configured backup directory.
  mkdirSync(backupRoot, { recursive: true });
  const targetPath = join(
    backupRoot,
    formatBackupName(options.now ?? new Date()),
  );
  const database = openDatabase(sourcePath);
  try {
    await database.backup(targetPath);
  } catch (error) {
    rmSync(targetPath, { force: true });
    throw error;
  } finally {
    database.close();
  }
  try {
    verifySqliteFile(targetPath);
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- Generated backup path inside backupRoot.
    chmodSync(targetPath, 0o600);
  } catch (error) {
    rmSync(targetPath, { force: true });
    throw error;
  }
  const removedPaths: string[] = [];
  for (const stale of listBackups(backupRoot).slice(retention)) {
    rmSync(stale, { force: true });
    removedPaths.push(stale);
  }
  return { backupPath: targetPath, removedPaths };
}

/**
 * Validates a backup file, replaces the target SQLite database cleanly
 * (clearing stale `-wal` and `-shm` files) and verifies migrations and integrity.
 *
 * @param options - Source backup file path and destination database path.
 * @returns Restored target path and source backup path.
 * @throws If the backup file is missing, unreadable or fails SQLite integrity checks.
 */
export function restoreDatabase(options: RestoreOptions): RestoreResult {
  const backupPath = resolve(options.backupPath);
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- Operator-provided backup path.
  if (!existsSync(backupPath)) {
    throw new Error('Backup file does not exist.');
  }
  const databasePath = resolve(options.databasePath);
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- Operator-configured target database directory.
  mkdirSync(dirname(databasePath), { recursive: true });
  const stagingPath = `${databasePath}.restore-tmp`;
  copyFileSync(backupPath, stagingPath);
  try {
    verifySqliteFile(stagingPath);
    rmSync(`${databasePath}-wal`, { force: true });
    rmSync(`${databasePath}-shm`, { force: true });
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- Atomic replacement at the operator-configured database path.
    renameSync(stagingPath, databasePath);
    const database = openDatabase(databasePath);
    try {
      migrateDatabase(database);
      const integrity = database.pragma('integrity_check', { simple: true });
      if (integrity !== 'ok') {
        throw new Error(
          `Restored database integrity failed: ${String(integrity)}`,
        );
      }
    } finally {
      database.close();
    }
  } catch (error) {
    rmSync(stagingPath, { force: true });
    rmSync(`${stagingPath}-wal`, { force: true });
    rmSync(`${stagingPath}-shm`, { force: true });
    throw error;
  }
  return { databasePath, restoredFrom: backupPath };
}
