import type { FastifyInstance, FastifyReply } from 'fastify';

import type { Database } from '../database/database';

export type HealthResponse = { status: 'ok' | 'unavailable'; time: string };

/** Public: used by the host's health check and by the app to wake a sleeping server. */
export function registerHealthRoute(app: FastifyInstance, database: Database): void {
  app.get('/health', async (_request, reply): Promise<HealthResponse | FastifyReply> => {
    const time = new Date().toISOString();
    try {
      await database.ping();
    } catch {
      return reply.status(503).send({ status: 'unavailable', time });
    }
    return { status: 'ok', time };
  });
}
