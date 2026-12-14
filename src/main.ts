import { setServers } from 'node:dns';

import { buildApp } from './app';
import { loadConfig } from './config/app-config';
import { describeStartupError } from './config/describe-startup-error';
import { MongoDatabase } from './database/mongo-database';
import { createRepositories } from './database/repositories';

async function main(): Promise<void> {
  const config = loadConfig(process.env);
  if (config.dnsServers.length > 0) setServers(config.dnsServers);
  const database = await MongoDatabase.connect(config.mongodbUri, config.mongodbDb);
  const repositories = await createRepositories(database.db);
  const app = await buildApp({ config, database, ...repositories });
  app.addHook('onClose', () => database.close());

  const stop = (): void => void app.close();
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop); // the host sends this before it restarts or sleeps the service

  await app.listen({ host: config.host, port: config.port });
}

main().catch((error: unknown) => {
  console.error(`The server could not start: ${describeStartupError(error)}`);
  process.exitCode = 1;
});
