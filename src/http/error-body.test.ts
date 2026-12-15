import Fastify from 'fastify';
import { describe, expect, it } from 'vitest';

import { errorBody } from './error-body';
import { notFound } from './not-found';

describe('errorBody', () => {
  it('has no `fields` unless they are given', () => {
    expect(errorBody('NotFound', 'Gone.')).toEqual({ error: 'NotFound', message: 'Gone.' });
    expect(errorBody('ValidationError', 'Bad.', { a: 'Required.' })).toEqual({
      error: 'ValidationError',
      message: 'Bad.',
      fields: { a: 'Required.' },
    });
  });
});

describe('notFound', () => {
  it('answers 404 naming what is missing', async () => {
    const app = Fastify();
    app.get('/x', async (_request, reply) => notFound(reply, 'Patient'));
    const response = await app.inject('/x');
    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({ error: 'NotFound', message: 'Patient not found.' });
  });
});
