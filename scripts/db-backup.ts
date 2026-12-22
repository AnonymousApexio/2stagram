import {
  backupDatabase,
  parseRetentionCount,
} from '../backend/src/db/backup.ts';

const databasePath = process.env.DATABASE_PATH ?? 'db/2stagram.db';
const backupDirectory = process.env.BACKUP_DIR ?? 'backups';
const retentionCount = parseRetentionCount(process.env.BACKUP_RETENTION);

const result = await backupDatabase({
  databasePath,
  backupDirectory,
  retentionCount,
});

console.log(`Sauvegarde créée : ${result.backupPath}`);
if (result.removedPaths.length > 0) {
  console.log(
    `Anciennes sauvegardes supprimées : ${result.removedPaths.length}`,
  );
}
