import type { FastifyInstance } from 'fastify';

import { LoginThrottle } from '../auth/login-throttle';
import { requireUser } from '../auth/require-user';
import { SessionService } from '../auth/session-service';
import type { Repositories } from '../database/repositories';
import { registerAccountRoutes } from './account-routes';
import { registerClinicRoutes } from './clinic-routes';
import { registerLoginRoute } from './login-route';
import { registerServiceRoutes } from './service-routes';

export type ApiDependencies = Repositories & { clock: () => Date };

/** Everything under `/api`. Only the login is public; new routes belong in the protected block. */
export async function registerApiRoutes(app: FastifyInstance, { users, sessions, clinic, services, clock }: ApiDependencies): Promise<void> {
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
    registerClinicRoutes(protectedApp, clinic);
    registerServiceRoutes(protectedApp, services);
  });
}
