import type { FastifyInstance } from 'fastify';

import { LoginThrottle } from '../auth/login-throttle';
import { requireUser } from '../auth/require-user';
import type { SessionRepository } from '../auth/session-repository';
import { SessionService } from '../auth/session-service';
import type { UserRepository } from '../users/user-repository';
import { registerAccountRoutes } from './account-routes';
import { registerLoginRoute } from './login-route';

export type ApiDependencies = { users: UserRepository; sessions: SessionRepository; clock: () => Date };

/** Everything under `/api`. Only the login is public; new routes belong in the protected block. */
export async function registerApiRoutes(app: FastifyInstance, { users, sessions, clock }: ApiDependencies): Promise<void> {
  const sessionService = new SessionService(sessions, clock);
  app.decorateRequest('user', null);
  app.decorateRequest('token', null);
  app.addHook('onRequest', async (_request, reply) => {
    reply.header('cache-control', 'no-store');
  });

  await registerLoginRoute(app, { users, sessions: sessionService, throttle: new LoginThrottle(clock) });

  await app.register(async (protectedApp) => {
    protectedApp.addHook('onRequest', requireUser(sessionService, users));
    registerAccountRoutes(protectedApp, { users, sessions: sessionService });
  });
}
