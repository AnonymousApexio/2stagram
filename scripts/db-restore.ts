import { restoreDatabase, selectBackupFile } from '../backend/src/db/backup.ts';

const databasePath = process.env.DATABASE_PATH ?? 'db/2stagram.db';
const backupDirectory = process.env.BACKUP_DIR ?? 'backups';
const selector = process.argv[2]?.trim();

if (!selector) {
  console.error('Utilisation : npm run db:restore -- <fichier.db | --latest>');
  process.exit(1);
}

const backupPath = selectBackupFile(backupDirectory, selector);
const result = restoreDatabase({ backupPath, databasePath });
console.log(
  `Base restaurée : ${result.databasePath} (depuis ${result.restoredFrom})`,
);
