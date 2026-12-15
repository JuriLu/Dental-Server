import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { type BackupEntry, BackupFileError, readBackupFile, writeBackupFile } from './backup-file';

const PASSPHRASE = 'a long enough passphrase';
const entries: BackupEntry[] = [
  { collection: 'patients', document: { _id: 'a', firstName: 'Arta', born: new Date('1990-05-01T00:00:00Z'), notes: null } },
  { collection: 'patients', document: { _id: 'b', firstName: 'Zoë "Z" \n Hoxha', photoUrl: 'data:image/png;base64,AAAA' } },
  { collection: 'counters', document: { _id: 'patients', value: 2 } },
];

async function* from(items: readonly BackupEntry[]): AsyncGenerator<BackupEntry> {
  yield* items;
}
async function collect(path: string, passphrase = PASSPHRASE): Promise<BackupEntry[]> {
  const found: BackupEntry[] = [];
  for await (const entry of readBackupFile(path, passphrase)) found.push(entry);
  return found;
}

describe('backup file', () => {
  let directory: string;
  let path: string;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'manadent-backup-'));
    path = join(directory, 'one.backup');
  });
  afterEach(() => rm(directory, { recursive: true, force: true }));

  it('gives back what was written, with dates and special characters intact', async () => {
    await writeBackupFile(path, PASSPHRASE, from(entries));
    expect(await collect(path)).toEqual(entries);
  });

  it('holds nothing readable', async () => {
    await writeBackupFile(path, PASSPHRASE, from(entries));
    const bytes = (await readFile(path)).toString('latin1');
    expect(bytes).not.toContain('Arta');
    expect(bytes).not.toContain('patients');
  });

  it('handles an empty database', async () => {
    await writeBackupFile(path, PASSPHRASE, from([]));
    expect(await collect(path)).toEqual([]);
  });

  it('refuses a wrong passphrase', async () => {
    await writeBackupFile(path, PASSPHRASE, from(entries));
    await expect(collect(path, 'another long passphrase')).rejects.toThrow('Wrong passphrase, or the file is damaged.');
  });

  it('refuses a file that was changed or cut short', async () => {
    await writeBackupFile(path, PASSPHRASE, from(entries));
    const bytes = await readFile(path);
    const changed = Buffer.from(bytes);
    changed[changed.length - 20] = (changed[changed.length - 20] ?? 0) ^ 1;
    await writeFile(join(directory, 'changed.backup'), changed);
    await writeFile(join(directory, 'short.backup'), bytes.subarray(0, bytes.length - 30));
    for (const name of ['changed.backup', 'short.backup']) {
      await expect(collect(join(directory, name))).rejects.toThrow(BackupFileError);
    }
  });

  it('refuses something that is not a backup', async () => {
    await writeFile(path, 'hello, this is just some text, and a bit longer than the header');
    await expect(collect(path)).rejects.toThrow('This is not a backup file.');
  });

  it('refuses a short passphrase, and never overwrites a file', async () => {
    await expect(writeBackupFile(path, 'short', from(entries))).rejects.toThrow('at least 16 characters');
    await writeBackupFile(path, PASSPHRASE, from(entries));
    await expect(writeBackupFile(path, PASSPHRASE, from(entries))).rejects.toThrow();
  });
});
