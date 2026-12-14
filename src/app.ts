import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import Fastify, { type FastifyInstance, type FastifyRequest } from 'fastify';

import type { SessionRepository } from './auth/session-repository';
import type { AppConfig } from './config/app-config';
import type { Database } from './database/database';
import { errorHandler } from './http/error-handler';
import { registerApiRoutes } from './routes/api-routes';
import { registerHealthRoute } from './routes/health-route';
import type { UserRepository } from './users/user-repository';

const BODY_LIMIT_BYTES = 2 * 1024 * 1024;

export type AppDependencies = {
  config: AppConfig;
  database: Database;
  users: UserRepository;
  sessions: SessionRepository;
  /** Tests move time forward to check expiry. */
  clock?: () => Date;
  /** Where log lines go; tests capture them. Defaults to standard output. */
  logStream?: { write(line: string): void };
};

/** The query string can hold a patient's name (`?q=`), so only the path is logged. */
function serializeRequest(request: FastifyRequest): { method: string; path: string } {
  return { method: request.method, path: request.url.split('?')[0] ?? '' };
}

export async function buildApp({
  config,
  database,
  users,
  sessions,
  clock = () => new Date(),
  logStream,
}: AppDependencies): Promise<FastifyInstance> {
  const app = Fastify({
    bodyLimit: BODY_LIMIT_BYTES,
    // Behind a host's proxy the caller's address is in a header; the login limit needs it.
    trustProxy: (_address: string, hop: number): boolean => hop < config.trustProxyHops,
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
  await app.register(registerApiRoutes, { prefix: '/api', users, sessions, clock });
  return app;
}
