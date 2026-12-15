import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { open, stat } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import { pipeline } from 'node:stream/promises';
import { createGunzip, createGzip } from 'node:zlib';

import { BSON } from 'mongodb';

/**
 * One backup file: `MDBK1`, a random salt and nonce, then the compressed lines encrypted with AES-256-GCM, then the
 * 16-byte tag that proves nothing was changed. Each line is one document, `{ "c": collection, "d": document }`, in
 * Extended JSON so that dates and other MongoDB types survive.
 */
const MAGIC = Buffer.from('MDBK1');
const SALT_BYTES = 16;
const NONCE_BYTES = 12;
const TAG_BYTES = 16;
const HEADER_BYTES = MAGIC.length + SALT_BYTES + NONCE_BYTES;
export const MIN_PASSPHRASE_LENGTH = 16;

export type BackupEntry = { collection: string; document: BSON.Document };

export class BackupFileError extends Error {
  public override name: string = 'BackupFileError';
}

function keyFor(passphrase: string, salt: Buffer): Buffer {
  if (passphrase.length < MIN_PASSPHRASE_LENGTH) {
    throw new BackupFileError(`The passphrase must have at least ${MIN_PASSPHRASE_LENGTH} characters.`);
  }
  return scryptSync(passphrase, salt, 32);
}

/** Writes the entries to `path`, encrypted. Memory use stays small however large the database is. */
export async function writeBackupFile(path: string, passphrase: string, entries: AsyncIterable<BackupEntry>): Promise<void> {
  const salt = randomBytes(SALT_BYTES);
  const nonce = randomBytes(NONCE_BYTES);
  const cipher = createCipheriv('aes-256-gcm', keyFor(passphrase, salt), nonce);

  async function* lines(): AsyncGenerator<string> {
    for await (const { collection, document } of entries) {
      yield `${BSON.EJSON.stringify({ c: collection, d: document }, { relaxed: false })}\n`;
    }
  }
  async function* withHeaderAndTag(encrypted: AsyncIterable<Buffer>): AsyncGenerator<Buffer> {
    yield Buffer.concat([MAGIC, salt, nonce]);
    yield* encrypted;
    yield cipher.getAuthTag();
  }

  await pipeline(lines, createGzip(), cipher, withHeaderAndTag, createWriteStream(path, { flags: 'wx' }));
}

/** Reads the entries back. Throws `BackupFileError` if the passphrase is wrong or the file was changed or cut short. */
export async function* readBackupFile(path: string, passphrase: string): AsyncGenerator<BackupEntry> {
  const { size } = await stat(path);
  if (size < HEADER_BYTES + TAG_BYTES) throw new BackupFileError('This is not a backup file.');

  const handle = await open(path, 'r');
  const header = Buffer.alloc(HEADER_BYTES);
  const tag = Buffer.alloc(TAG_BYTES);
  try {
    await handle.read(header, 0, HEADER_BYTES, 0);
    await handle.read(tag, 0, TAG_BYTES, size - TAG_BYTES);
  } finally {
    await handle.close();
  }
  if (!header.subarray(0, MAGIC.length).equals(MAGIC)) throw new BackupFileError('This is not a backup file.');

  const salt = header.subarray(MAGIC.length, MAGIC.length + SALT_BYTES);
  const nonce = header.subarray(MAGIC.length + SALT_BYTES);
  const decipher = createDecipheriv('aes-256-gcm', keyFor(passphrase, salt), nonce);
  decipher.setAuthTag(tag);

  const text = createReadStream(path, { start: HEADER_BYTES, end: size - TAG_BYTES - 1 }).pipe(decipher).pipe(createGunzip());
  const failed = new Promise<never>((_, reject) => {
    for (const stream of [decipher, text]) stream.on('error', reject);
  });
  failed.catch(() => undefined); // reported below, where the reading stops

  try {
    const reader = createInterface({ input: text, crlfDelay: Infinity });
    const iterator = reader[Symbol.asyncIterator]();
    while (true) {
      const next = await Promise.race([iterator.next(), failed]);
      if (next.done) return;
      const { c, d } = BSON.EJSON.parse(next.value) as { c: string; d: BSON.Document };
      yield { collection: c, document: d };
    }
  } catch (error) {
    if (error instanceof BackupFileError) throw error;
    throw new BackupFileError('Wrong passphrase, or the file is damaged.');
  }
}
