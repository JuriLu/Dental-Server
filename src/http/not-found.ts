import type { FastifyReply } from 'fastify';

import { errorBody } from './error-body';

export function notFound(reply: FastifyReply, what: string): FastifyReply {
  return reply.status(404).send(errorBody('NotFound', `${what} not found.`));
}
