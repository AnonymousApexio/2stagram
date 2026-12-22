import { listBackups, restoreDatabase } from '../backend/src/db/backup.ts';

const databasePath = process.env.DATABASE_PATH ?? 'db/2stagram.db';
const backupDirectory = process.env.BACKUP_DIR ?? 'backups';
const arg = process.argv[2]?.trim();

let backupPath = arg;
if (arg === '--latest') {
  backupPath = listBackups(backupDirectory)[0];
  if (!backupPath) {
    console.error(`Aucune sauvegarde disponible dans ${backupDirectory}.`);
    process.exit(1);
  }
}

if (!backupPath) {
  console.error('Utilisation : npm run db:restore -- <fichier.db | --latest>');
  process.exit(1);
}

const result = restoreDatabase({ backupPath, databasePath });
console.log(
  `Base restaurée : ${result.databasePath} (depuis ${result.restoredFrom})`,
);
