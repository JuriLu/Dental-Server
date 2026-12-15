import { setServers } from 'node:dns';
import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';

import { MongoSessionRepository } from '../auth/session-repository';
import { loadConfig } from '../config/app-config';
import { describeStartupError } from '../config/describe-startup-error';
import { MongoDatabase } from '../database/mongo-database';
import { passwordProblem, saveAdmin } from '../users/save-admin';
import { MongoUserRepository } from '../users/user-repository';

/** `npm run admin:create`: asks for the details, so the password is never in a file or the shell history. */
async function main(): Promise<void> {
  if (!process.stdin.isTTY) throw new Error('Run this in a terminal you can type in.');
  const config = loadConfig(process.env);
  if (config.dnsServers.length > 0) setServers(config.dnsServers);
  const database = await MongoDatabase.connect(config.mongodbUri, config.mongodbDb);

  let muted = false;
  const output = new Writable({
    write(chunk, _encoding, done): void {
      if (!muted) process.stdout.write(chunk);
      done();
    },
  });
  const terminal = createInterface({ input: process.stdin, output, terminal: true });
  const ask = async (question: string): Promise<string> => (await terminal.question(question)).trim();
  const askHidden = async (question: string): Promise<string> => {
    process.stdout.write(question);
    muted = true;
    try {
      return await terminal.question('');
    } finally {
      muted = false;
      process.stdout.write('\n');
    }
  };

  try {
    const users = await MongoUserRepository.create(database.db);
    const sessions = await MongoSessionRepository.create(database.db);

    const email = await ask('Email: ');
    if (!/^\S+@\S+\.\S+$/.test(email)) return console.error('That is not an email address.');
    const existing = await users.findByEmail(email);
    if (existing && (await ask('This account exists. Set a new password? (y/N) ')).toLowerCase() !== 'y') return;
    const firstName = existing?.firstName ?? (await ask('First name: '));
    const lastName = existing?.lastName ?? (await ask('Last name: '));

    const password = await askHidden('Password: ');
    const problem = passwordProblem(password);
    if (problem) return console.error(problem);
    if ((await askHidden('Repeat password: ')) !== password) return console.error('The passwords differ.');

    const result = await saveAdmin(users, sessions, { email, firstName, lastName, password });
    process.stdout.write(result === 'created' ? 'Admin created.\n' : 'Password changed; signed out everywhere.\n');
  } finally {
    terminal.close();
    await database.close();
  }
}

main().catch((error: unknown) => {
  console.error(`The admin was not saved: ${describeStartupError(error)}`);
  process.exitCode = 1;
});
