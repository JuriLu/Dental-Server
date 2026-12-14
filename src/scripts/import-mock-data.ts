import { setServers } from 'node:dns';
import { readFile } from 'node:fs/promises';

import { loadConfig } from '../config/app-config';
import { describeStartupError } from '../config/describe-startup-error';
import { MongoDatabase } from '../database/mongo-database';
import { createRepositories } from '../database/repositories';
import { importMockData, type MockData } from '../import/import-mock-data';

/** `npm run import:mock`: copies clinic settings and services from the mock's db.json. */
async function main(): Promise<void> {
  const config = loadConfig(process.env);
  if (config.dnsServers.length > 0) setServers(config.dnsServers);
  const data = JSON.parse(await readFile('db.json', 'utf8')) as MockData;

  const database = await MongoDatabase.connect(config.mongodbUri, config.mongodbDb);
  try {
    const { clinic, services } = await createRepositories(database.db);
    const result = await importMockData(data, clinic, services);
    process.stdout.write(`Clinic profile: ${result.clinic ? 'imported' : 'left as it was'}.\n`);
    process.stdout.write(`Services imported: ${result.services}.\n`);
  } finally {
    await database.close();
  }
}

main().catch((error: unknown) => {
  console.error(`The import failed: ${describeStartupError(error)}`);
  process.exitCode = 1;
});
