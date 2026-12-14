import type { FastifyError, FastifyReply, FastifyRequest } from 'fastify';

import { InvalidFieldsError } from './invalid-fields-error';

type SchemaError = NonNullable<FastifyError['validation']>[number];

/** `/items/0/qty` becomes `items[0].qty`, the field names the app already understands. */
function fieldName({ instancePath, params }: SchemaError): string {
  const extra = params.missingProperty ?? params.additionalProperty;
  const segments = instancePath.split('/').slice(1);
  if (typeof extra === 'string') segments.push(extra);
  return segments.reduce((name, s) => (/^\d+$/.test(s) ? `${name}[${s}]` : name ? `${name}.${s}` : s), '');
}

function fieldMessage({ keyword, message, params }: SchemaError): string {
  // `\S` is how a schema says "not blank".
  if (keyword === 'required' || (keyword === 'pattern' && params.pattern === '\\S')) return 'Required.';
  if (keyword === 'additionalProperties') return 'Unknown field.';
  if (keyword === 'pattern' && String(params.pattern).includes('@')) return 'Invalid email.';
  return message ?? 'Invalid value.';
}

/** Turns every failure into the contract's `{ error, message, fields? }` shape. */
export function errorHandler(error: FastifyError, request: FastifyRequest, reply: FastifyReply): FastifyReply {
  if (error.validation) {
    const fields = Object.fromEntries(error.validation.map((e) => [fieldName(e) || 'body', fieldMessage(e)]));
    return reply.status(400).send({ error: 'ValidationError', message: 'Some fields are invalid.', fields });
  }

  if (error instanceof InvalidFieldsError) {
    return reply.status(400).send({ error: 'ValidationError', message: error.message, fields: error.fields });
  }

  const status = error.statusCode ?? 500;
  if (status < 500) return reply.status(status).send({ error: 'BadRequest', message: error.message });

  // Database errors can quote the record that failed, so the message is neither logged nor sent.
  const frames = error.stack?.split('\n').filter((line) => line.trimStart().startsWith('at '));
  request.log.error({ name: error.name, code: error.code, frames }, 'request failed');
  return reply.status(500).send({ error: 'InternalError', message: 'Something went wrong.' });
}
