import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { useTestDatabase } from '../test-support/mongo-test-database';
import { backUp, backupFileName, pruneBackups, restore, verifyBackup } from './backup';

const PASSPHRASE = 'a long enough passphrase';

describe('backup file names', () => {
  it('use UTC and sort by time', () => {
    expect(backupFileName(new Date('2026-12-15T14:25:30.123Z'))).toBe('manadent-20261215-142530.backup');
  });
});

describe('backing up and restoring', () => {
  const test = useTestDatabase();
  let directory: string;
  let path: string;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'manadent-backup-'));
    path = join(directory, 'manadent-20261215-142530.backup');
    const { db } = test.get();
    await db.collection('patients').insertMany([
      { _id: 'a' as never, firstName: 'Arta', createdAt: new Date('2026-12-01T10:00:00Z') },
      { _id: 'b' as never, firstName: 'Marco', createdAt: new Date('2026-12-02T10:00:00Z') },
    ]);
    await db.collection('counters').insertOne({ _id: 'patients' as never, value: 2 });
    await db.collection('sessions').insertOne({ _id: 'secret-token-hash' as never });
  });
  afterEach(() => rm(directory, { recursive: true, force: true }));

  it('saves every collection but the login sessions, and the file opens', async () => {
    const counts = await backUp(test.get().db, path, PASSPHRASE);
    expect(counts).toEqual({ counters: 1, patients: 2 });
    expect(await verifyBackup(path, PASSPHRASE)).toEqual(counts);
  });

  it('restores into an empty database exactly what was saved', async () => {
    await backUp(test.get().db, path, PASSPHRASE);
    const target = test.get().db.client.db('restored');
    await target.dropDatabase();
    expect(await restore(target, path, PASSPHRASE)).toEqual({ counters: 1, patients: 2 });
    expect(await target.collection('patients').find().sort({ _id: 1 }).toArray()).toEqual(
      await test.get().db.collection('patients').find().sort({ _id: 1 }).toArray(),
    );
    await target.dropDatabase();
  });

  it('restores more documents than one batch holds', async () => {
    const { db } = test.get();
    await db.collection('patients').insertMany(Array.from({ length: 1200 }, (_, i) => ({ _id: `p${i}` as never, n: i })));
    await backUp(db, path, PASSPHRASE);
    const target = db.client.db('restored-big');
    await target.dropDatabase();
    expect((await restore(target, path, PASSPHRASE)).patients).toBe(1202);
    await target.dropDatabase();
  });

  it('refuses to restore into a database that has data, and leaves it alone', async () => {
    await backUp(test.get().db, path, PASSPHRASE);
    await expect(restore(test.get().db, path, PASSPHRASE)).rejects.toThrow('is not empty');
    expect(await test.get().db.collection('patients').countDocuments()).toBe(2);
  });

  it('restores nothing when the passphrase is wrong', async () => {
    await backUp(test.get().db, path, PASSPHRASE);
    const target = test.get().db.client.db('restored-wrong');
    await target.dropDatabase();
    await expect(restore(target, path, 'another long passphrase')).rejects.toThrow('Wrong passphrase');
    expect(await target.listCollections().toArray()).toEqual([]);
  });
});

describe('pruneBackups', () => {
  let directory: string;
  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'manadent-prune-'));
  });
  afterEach(() => rm(directory, { recursive: true, force: true }));

  it('keeps the newest ones and touches no other file', async () => {
    const names = [1, 2, 3, 4].map((day) => `manadent-2026120${day}-100000.backup`);
    for (const name of [...names, 'notes.txt', 'manadent-latest.backup']) await writeFile(join(directory, name), 'x');
    expect(await pruneBackups(directory, 2)).toEqual(names.slice(0, 2));
    expect((await readdir(directory)).sort()).toEqual(['manadent-20261203-100000.backup', 'manadent-20261204-100000.backup', 'manadent-latest.backup', 'notes.txt']);
  });
});
