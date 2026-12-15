import type { FastifyReply, FastifyRequest } from 'fastify';

import { errorBody } from '../http/error-body';
import type { StoredUser } from '../users/user';
import type { UserRepository } from '../users/user-repository';
import type { SessionService } from './session-service';

declare module 'fastify' {
  interface FastifyRequest {
    /** Set on every protected route, together with `token`. */
    user: StoredUser | null;
    token: string | null;
  }
}

const BEARER = /^Bearer ([\w-]+)$/;

/** Rejects a request without a live session before its body is read. */
export function requireUser(sessions: SessionService, users: UserRepository) {
  return async (request: FastifyRequest, reply: FastifyReply): Promise<FastifyReply | void> => {
    const token = BEARER.exec(request.headers.authorization ?? '')?.[1];
    const userId = token ? await sessions.resolve(token) : null;
    const user = userId ? await users.findById(userId) : null;
    if (!token || !user) {
      return reply.status(401).send(errorBody('Unauthorized', 'Missing or invalid token.'));
    }
    request.user = user;
    request.token = token;
  };
}

/** For handlers behind `requireUser`. */
export function signedIn(request: FastifyRequest): { user: StoredUser; token: string } {
  const { user, token } = request;
  if (!user || !token) throw new Error('Route is not protected by requireUser');
  return { user, token };
}
