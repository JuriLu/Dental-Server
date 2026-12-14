import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import Fastify, { type FastifyInstance, type FastifyRequest } from 'fastify';

import type { AppConfig } from './config/app-config';
import type { Database } from './database/database';
import { errorHandler } from './http/error-handler';
import { registerHealthRoute } from './routes/health-route';

const BODY_LIMIT_BYTES = 2 * 1024 * 1024;

export type AppDependencies = {
  config: AppConfig;
  database: Database;
  /** Where log lines go; tests capture them. Defaults to standard output. */
  logStream?: { write(line: string): void };
};

/** The query string can hold a patient's name (`?q=`), so only the path is logged. */
function serializeRequest(request: FastifyRequest): { method: string; path: string } {
  return { method: request.method, path: request.url.split('?')[0] ?? '' };
}

export async function buildApp({ config, database, logStream }: AppDependencies): Promise<FastifyInstance> {
  const app = Fastify({
    bodyLimit: BODY_LIMIT_BYTES,
    logger: {
      level: config.nodeEnv === 'test' && !logStream ? 'silent' : 'info',
      serializers: { req: serializeRequest },
      ...(logStream && { stream: logStream }),
    },
    // Fastify's defaults convert types and silently drop unknown fields. Both would let bad input through.
    ajv: { customOptions: { coerceTypes: false, removeAdditional: false } },
  });

  app.setErrorHandler(errorHandler);
  app.setNotFoundHandler((_request, reply) =>
    reply.status(404).send({ error: 'NotFound', message: 'Resource not found.' }),
  );

  await app.register(helmet);
  await app.register(cors, {
    origin: [...config.corsOrigins],
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
    exposedHeaders: ['X-Total-Count'],
  });

  registerHealthRoute(app, database);
  return app;
}
