import { readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';

import type { Db, Document } from 'mongodb';

import { type BackupEntry, BackupFileError, readBackupFile, writeBackupFile } from './backup-file';

export const BACKUP_KEEP = 30;
const FILE_PATTERN = /^manadent-\d{8}-\d{6}\.backup$/;
/** Login tokens are not worth keeping: everyone signs in again after a restore. */
const SKIPPED = new Set(['sessions']);
const BATCH_SIZE = 500;

export type BackupCounts = Record<string, number>;

/** `manadent-20261215-142530.backup`, in UTC so that names sort by time. */
export function backupFileName(now: Date): string {
  const stamp = now.toISOString().replace(/\.\d+Z$/, '').replace(/[-:]/g, '').replace('T', '-');
  return `manadent-${stamp}.backup`;
}

async function* documentsOf(db: Db, counts: BackupCounts): AsyncGenerator<BackupEntry> {
  const collections = await db.listCollections({}, { nameOnly: true }).toArray();
  for (const { name } of collections.sort((a, b) => a.name.localeCompare(b.name))) {
    if (SKIPPED.has(name) || name.startsWith('system.')) continue;
    counts[name] = 0;
    for await (const document of db.collection(name).find()) {
      counts[name] = (counts[name] ?? 0) + 1;
      yield { collection: name, document };
    }
  }
}

/** Saves every collection to an encrypted file. Returns how many documents each held. */
export async function backUp(db: Db, path: string, passphrase: string): Promise<BackupCounts> {
  const counts: BackupCounts = {};
  await writeBackupFile(path, passphrase, documentsOf(db, counts));
  return counts;
}

/** Reads the whole file, so a wrong passphrase or a damaged file shows up before anything is restored. */
export async function verifyBackup(path: string, passphrase: string): Promise<BackupCounts> {
  const counts: BackupCounts = {};
  for await (const { collection } of readBackupFile(path, passphrase)) counts[collection] = (counts[collection] ?? 0) + 1;
  return counts;
}

/**
 * Puts a backup into an **empty** database. It never merges into or overwrites data, so a mistake cannot destroy
 * what is there. Indexes are not in the backup: the server creates them when it starts.
 */
export async function restore(db: Db, path: string, passphrase: string): Promise<BackupCounts> {
  const expected = await verifyBackup(path, passphrase);
  for (const { name } of await db.listCollections({}, { nameOnly: true }).toArray()) {
    if (await db.collection(name).findOne({})) {
      throw new BackupFileError(`The database "${db.databaseName}" is not empty, so nothing was restored.`);
    }
  }

  const restored: BackupCounts = {};
  let batch: { collection: string; documents: Document[] } | null = null;
  const flush = async (): Promise<void> => {
    if (batch && batch.documents.length > 0) {
      await db.collection(batch.collection).insertMany(batch.documents);
      restored[batch.collection] = (restored[batch.collection] ?? 0) + batch.documents.length;
    }
    batch = null;
  };
  for await (const { collection, document } of readBackupFile(path, passphrase)) {
    if (batch && (batch.collection !== collection || batch.documents.length >= BATCH_SIZE)) await flush();
    batch ??= { collection, documents: [] };
    batch.documents.push(document);
  }
  await flush();

  if (JSON.stringify(restored) !== JSON.stringify(expected)) {
    throw new BackupFileError('The restored counts differ from the backup.');
  }
  return restored;
}

/** Deletes the oldest backups so that `keep` remain. Only files named like ours are touched. */
export async function pruneBackups(directory: string, keep = BACKUP_KEEP): Promise<string[]> {
  const names = (await readdir(directory)).filter((name) => FILE_PATTERN.test(name)).sort();
  const old = names.slice(0, Math.max(0, names.length - keep));
  await Promise.all(old.map((name) => rm(join(directory, name))));
  return old;
}
