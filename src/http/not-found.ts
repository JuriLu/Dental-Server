import type { FastifyReply } from 'fastify';

export function notFound(reply: FastifyReply, what: string): FastifyReply {
  return reply.status(404).send({ error: 'NotFound', message: `${what} not found.` });
}
