import { setServers } from 'node:dns';

import { restore, verifyBackup } from '../backup/backup';
import { BackupFileError } from '../backup/backup-file';
import { loadConfig } from '../config/app-config';
import { describeStartupError } from '../config/describe-startup-error';
import { MongoDatabase } from '../database/mongo-database';

/**
 * `npm run backup:restore -- <file> <database>`: fills an empty database from a backup. The database name is required,
 * so the target is always a choice. Use a new name to try a restore; the live name only after losing the data.
 * `--check` only opens the file.
 */
async function main(): Promise<void> {
  const [path, target] = process.argv.slice(2).filter((argument) => argument !== '--check');
  const checkOnly = process.argv.includes('--check');
  const passphrase = process.env.BACKUP_PASSPHRASE ?? '';
  if (!path || (!checkOnly && !target)) {
    throw new BackupFileError('Usage: npm run backup:restore -- <file> <database>   (or <file> --check)');
  }

  if (checkOnly) {
    const counts = await verifyBackup(path, passphrase);
    process.stdout.write(`The file opens. ${JSON.stringify(counts)}\n`);
    return;
  }

  const config = loadConfig(process.env);
  if (config.dnsServers.length > 0) setServers(config.dnsServers);
  const database = await MongoDatabase.connect(config.mongodbUri, target as string);
  try {
    const counts = await restore(database.db, path, passphrase);
    process.stdout.write(`Restored into "${target}": ${JSON.stringify(counts)}\n`);
  } finally {
    await database.close();
  }
}

main().catch((error: unknown) => {
  console.error(`The restore failed: ${describeStartupError(error)}`);
  process.exitCode = 1;
});
