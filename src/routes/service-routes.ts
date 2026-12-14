import type { FastifyInstance, FastifyReply } from 'fastify';

import type { RecordRepository } from '../database/record-repository';
import { type ListRules, parseListQuery } from '../http/list-query';
import { CURRENCIES, type Service, type ServiceBody, toService, toServiceChanges } from '../price-list/service';
import { LANGUAGES } from '../users/user';

const LIST_RULES: ListRules = {
  fields: {
    name: 'string',
    category: 'string',
    active: 'boolean',
    'prices.ALL': 'number',
    'prices.EUR': 'number',
    createdAt: 'date',
    updatedAt: 'date',
  },
  search: ['name', 'category', ...LANGUAGES.map((l) => `translations.${l}`)],
};

const optionalName = { type: 'string', maxLength: 200, nullable: true };
const price = { type: 'number', minimum: 0, maximum: 1_000_000_000 };

const properties = {
  name: { type: 'string', maxLength: 200, pattern: '\\S' },
  translations: {
    type: 'object',
    nullable: true,
    additionalProperties: false,
    properties: Object.fromEntries(LANGUAGES.map((l) => [l, optionalName])),
  },
  category: optionalName,
  prices: {
    type: 'object',
    additionalProperties: false,
    required: [...CURRENCIES],
    properties: Object.fromEntries(CURRENCIES.map((c) => [c, price])),
  },
  active: { type: 'boolean' },
};

const patchBody = { type: 'object', additionalProperties: false, properties };
const fullBody = { ...patchBody, required: ['name', 'prices'] };

type FullBody = ServiceBody & Pick<Service, 'name' | 'prices'>;
type ById = { id: string };

const notFound = (reply: FastifyReply): FastifyReply =>
  reply.status(404).send({ error: 'NotFound', message: 'Service not found.' });

export function registerServiceRoutes(app: FastifyInstance, services: RecordRepository<Service>): void {
  app.get<{ Querystring: Record<string, unknown> }>('/services', async (request, reply) => {
    const query = parseListQuery(request.query, LIST_RULES);
    const { items, total } = await services.list(query);
    if (query.paginated) reply.header('x-total-count', total);
    return items;
  });

  app.get<{ Params: ById }>('/services/:id', async (request, reply) => {
    return (await services.findById(request.params.id)) ?? notFound(reply);
  });

  app.post<{ Body: FullBody }>('/services', { schema: { body: fullBody } }, async (request, reply) => {
    return reply.status(201).send(await services.create(toService(request.body)));
  });

  app.put<{ Params: ById; Body: FullBody }>('/services/:id', { schema: { body: fullBody } }, async (request, reply) => {
    return (await services.update(request.params.id, toService(request.body))) ?? notFound(reply);
  });

  app.patch<{ Params: ById; Body: ServiceBody }>('/services/:id', { schema: { body: patchBody } }, async (request, reply) => {
    return (await services.update(request.params.id, toServiceChanges(request.body))) ?? notFound(reply);
  });

  app.delete<{ Params: ById }>('/services/:id', async (request, reply) => {
    return (await services.remove(request.params.id)) ? {} : notFound(reply);
  });
}
