import type { FastifyInstance } from 'fastify';

import type { LoginThrottle } from '../auth/login-throttle';
import { hashPassword, MAX_PASSWORD_LENGTH, verifyPassword } from '../auth/password-hasher';
import type { SessionService } from '../auth/session-service';
import { errorBody } from '../http/error-body';
import type { JsonSchema } from '../http/json-schema';
import { toPublicUser } from '../users/user';
import type { UserRepository } from '../users/user-repository';

type LoginBody = { email: string; password: string };

const body: JsonSchema = {
  type: 'object',
  required: ['email', 'password'],
  additionalProperties: false,
  properties: {
    email: { type: 'string', maxLength: 254 },
    password: { type: 'string', maxLength: MAX_PASSWORD_LENGTH },
  },
};

export type LoginDependencies = { users: UserRepository; sessions: SessionService; throttle: LoginThrottle };

export async function registerLoginRoute(app: FastifyInstance, { users, sessions, throttle }: LoginDependencies): Promise<void> {
  // Checked when the email is unknown, so both failures take as long and do not reveal which emails exist.
  const decoyHash = await hashPassword('no account has this password');

  app.post<{ Body: LoginBody }>('/auth/login', { schema: { body } }, async (request, reply) => {
    const wait = throttle.register(request.ip);
    if (wait > 0) {
      return reply
        .status(429)
        .header('retry-after', wait)
        .send(errorBody('TooManyRequests', 'Too many failed attempts. Try again later.'));
    }

    const { email, password } = request.body;
    const user = await users.findByEmail(email.trim());
    const matches = await verifyPassword(password, user?.passwordHash ?? decoyHash);
    if (!user || !matches) {
      return reply.status(401).send(errorBody('Unauthorized', 'Invalid email or password.'));
    }

    throttle.clear(request.ip);
    return { token: await sessions.start(user.id), user: toPublicUser(user) };
  });
}
