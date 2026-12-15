import type { FastifyInstance } from 'fastify';

import { errorBody } from '../http/error-body';
import type { JsonSchema } from '../http/json-schema';
import { signedIn } from '../auth/require-user';
import type { SessionService } from '../auth/session-service';
import { LANGUAGES, toPublicUser, type UserPatch } from '../users/user';
import { EmailTakenError, type UserRepository } from '../users/user-repository';

const name: JsonSchema = { type: 'string', maxLength: 100 };

const patchBody: JsonSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    firstName: name,
    lastName: name,
    email: { type: 'string', maxLength: 254, pattern: '^\\S+@\\S+\\.\\S+$' },
    preferences: {
      type: 'object',
      additionalProperties: false,
      properties: {
        language: { type: 'string', enum: LANGUAGES },
        dateFormat: { type: 'string', minLength: 1, maxLength: 30 },
        weekStartsOn: { type: 'integer', enum: [0, 1] },
      },
    },
  },
};

export type AccountDependencies = { users: UserRepository; sessions: SessionService };

/** The signed-in user's own routes. Register behind `requireUser`. */
export function registerAccountRoutes(app: FastifyInstance, { users, sessions }: AccountDependencies): void {
  app.post('/auth/logout', async (request, reply) => {
    await sessions.end(signedIn(request).token);
    return reply.status(204).send();
  });

  app.get('/me', async (request) => toPublicUser(signedIn(request).user));

  app.patch<{ Body: UserPatch }>('/me', { schema: { body: patchBody } }, async (request, reply) => {
    try {
      const updated = await users.update(signedIn(request).user.id, request.body);
      if (!updated) return reply.status(404).send(errorBody('NotFound', 'User not found.'));
      return toPublicUser(updated);
    } catch (error) {
      if (!(error instanceof EmailTakenError)) throw error;
      return reply.status(400).send(errorBody('ValidationError', 'Some fields are invalid.', { email: 'Already in use.' }));
    }
  });
}
