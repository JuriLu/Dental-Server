import Fastify, { type FastifyInstance } from 'fastify';
import { beforeEach, describe, expect, it } from 'vitest';

import { errorHandler } from './error-handler';
import { InvalidFieldsError } from './invalid-fields-error';

describe('errorHandler', () => {
  let app: FastifyInstance;

  beforeEach(() => {
    app = Fastify({ ajv: { customOptions: { coerceTypes: false, removeAdditional: false } } });
    app.setErrorHandler(errorHandler);
  });

  const validated = async (schema: object, payload: unknown): Promise<{ status: number; body: unknown }> => {
    app.post('/x', { schema: { body: schema } }, async () => ({}));
    await app.ready();
    const response = await app.inject({ method: 'POST', url: '/x', payload: payload as object });
    return { status: response.statusCode, body: response.json() };
  };

  it('sends the fields of an InvalidFieldsError', async () => {
    app.get('/x', async () => {
      throw new InvalidFieldsError({ end: 'Must be after start.' });
    });
    const response = await app.inject('/x');
    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual({
      error: 'ValidationError',
      message: 'Some fields are invalid.',
      fields: { end: 'Must be after start.' },
    });
  });

  it('writes schema failures with the names the app uses', async () => {
    const schema = { type: 'object', required: ['a'], properties: { a: { type: 'object', properties: { b: { type: 'string' } } } } };
    expect((await validated(schema, { a: { b: 1 } })).body).toMatchObject({ fields: { 'a.b': 'must be string' } });
  });

  it('says "Required." for a missing field', async () => {
    const schema = { type: 'object', required: ['a'], properties: {} };
    expect((await validated(schema, {})).body).toMatchObject({ fields: { a: 'Required.' } });
  });

  it('says "Required." for a blank field', async () => {
    const schema = { type: 'object', properties: { b: { type: 'string', pattern: '\\S' } } };
    expect((await validated(schema, { b: ' ' })).body).toMatchObject({ fields: { b: 'Required.' } });
  });

  it('says "Unknown field." for an extra field', async () => {
    const schema = { type: 'object', additionalProperties: false, properties: {} };
    expect((await validated(schema, { z: 1 })).body).toMatchObject({ fields: { z: 'Unknown field.' } });
  });

  it('says "Invalid email." for a failed email pattern', async () => {
    const schema = { type: 'object', properties: { email: { type: 'string', pattern: '^\\S+@\\S+$' } } };
    expect((await validated(schema, { email: 'nope' })).body).toMatchObject({ fields: { email: 'Invalid email.' } });
  });

  it('names the field `body` when the whole body is wrong', async () => {
    expect((await validated({ type: 'object' }, [])).body).toMatchObject({ fields: { body: 'must be object' } });
  });

  it('indexes array items as items[0].qty', async () => {
    const schema = {
      type: 'object',
      properties: { items: { type: 'array', items: { type: 'object', properties: { qty: { type: 'number' } } } } },
    };
    expect((await validated(schema, { items: [{ qty: '1' }] })).body).toMatchObject({
      fields: { 'items[0].qty': 'must be number' },
    });
  });

  it('keeps the status and message of a client error', async () => {
    app.get('/x', async () => {
      throw Object.assign(new Error('Too big.'), { statusCode: 413 });
    });
    const response = await app.inject('/x');
    expect(response.statusCode).toBe(413);
    expect(response.json()).toEqual({ error: 'BadRequest', message: 'Too big.' });
  });

  it('hides the message of a server error', async () => {
    app.get('/x', async () => {
      throw new Error('duplicate key: Arta Hoxha');
    });
    const response = await app.inject('/x');
    expect(response.statusCode).toBe(500);
    expect(response.json()).toEqual({ error: 'InternalError', message: 'Something went wrong.' });
  });
});
