import type { FastifyInstance } from 'fastify';

import { LoginThrottle } from '../auth/login-throttle';
import { requireUser } from '../auth/require-user';
import { SessionService } from '../auth/session-service';
import type { Repositories } from '../database/repositories';
import { InvoiceNumbering } from '../invoices/invoice-numbering';
import { registerAccountRoutes } from './account-routes';
import { registerAppointmentRoutes } from './appointment-routes';
import { registerClinicRoutes } from './clinic-routes';
import { registerDashboardRoute } from './dashboard-route';
import { registerInvoiceRoutes } from './invoice-routes';
import { registerLoginRoute } from './login-route';
import { registerPatientRoutes } from './patient-routes';
import { registerServiceRoutes } from './service-routes';

export type ApiDependencies = Repositories & { clock: () => Date };

/** Everything under `/api`. Only the login is public; new routes belong in the protected block. */
export async function registerApiRoutes(app: FastifyInstance, { clock, ...repositories }: ApiDependencies): Promise<void> {
  const { users, sessions, clinic, services, counters } = repositories;
  const numbering = new InvoiceNumbering(counters, clinic);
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
    registerClinicRoutes(protectedApp, clinic, numbering);
    registerServiceRoutes(protectedApp, services);
    registerPatientRoutes(protectedApp, repositories);
    registerAppointmentRoutes(protectedApp, repositories);
    registerInvoiceRoutes(protectedApp, repositories, clinic, numbering, clock);
    registerDashboardRoute(protectedApp, repositories, clock);
  });
}
