import type { FastifyInstance } from 'fastify';

import type { Database } from '../database/database';

/** Public: used by the host's health check and by the app to wake a sleeping server. */
export function registerHealthRoute(app: FastifyInstance, database: Database): void {
  app.get('/health', async (_request, reply) => {
    const time = new Date().toISOString();
    try {
      await database.ping();
    } catch {
      return reply.status(503).send({ status: 'unavailable', time });
    }
    return { status: 'ok', time };
  });
}
