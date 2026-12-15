import { setServers } from 'node:dns';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';

import { backUp, backupFileName, BACKUP_KEEP, pruneBackups, verifyBackup } from '../backup/backup';
import { loadConfig } from '../config/app-config';
import { describeStartupError } from '../config/describe-startup-error';
import { MongoDatabase } from '../database/mongo-database';

/** `npm run backup`: an encrypted copy of the database in `BACKUP_DIR`, keeping the last 30. */
async function main(): Promise<void> {
  const config = loadConfig(process.env);
  if (config.dnsServers.length > 0) setServers(config.dnsServers);
  const passphrase = process.env.BACKUP_PASSPHRASE ?? '';
  const directory = process.env.BACKUP_DIR || 'backups';
  await mkdir(directory, { recursive: true });
  const path = join(directory, backupFileName(new Date()));

  const database = await MongoDatabase.connect(config.mongodbUri, config.mongodbDb);
  try {
    const counts = await backUp(database.db, path, passphrase);
    // Read it back: a backup that cannot be opened is not a backup.
    await verifyBackup(path, passphrase);
    const removed = await pruneBackups(directory);
    process.stdout.write(`Saved ${path}\n`);
    for (const [name, count] of Object.entries(counts)) process.stdout.write(`  ${name}: ${count}\n`);
    process.stdout.write(`Kept the last ${BACKUP_KEEP}; removed ${removed.length} older.\n`);
  } finally {
    await database.close();
  }
}

main().catch((error: unknown) => {
  console.error(`The backup failed: ${describeStartupError(error)}`);
  process.exitCode = 1;
});
