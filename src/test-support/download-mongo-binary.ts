import { MongoBinary } from 'mongodb-memory-server-core';

/**
 * Runs once, before any test file. Without it, every file that starts a database downloads the MongoDB binary at
 * the same moment on a fresh machine (such as CI), and they fight over its lock file.
 */
export default async function downloadMongoBinary(): Promise<void> {
  await MongoBinary.getPath();
}
