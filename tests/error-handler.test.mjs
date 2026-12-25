import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

import { env } from '../dist/config/env.js';
import { errorHandler } from '../dist/middlewares/errorHandler.js';
import { ApiError } from '../dist/utils/ApiError.js';

// The server compiles to CommonJS, so use the same zod module instance for
// `instanceof ZodError` to behave exactly as it does at runtime.
const require = createRequire(import.meta.url);
const { z } = require('zod');

function run(error, { headersSent = false } = {}) {
  return new Promise((resolve) => {
    const res = {
      headersSent,
      statusCode: null,
      body: null,
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(payload) {
        this.body = payload;
        resolve({ res: this, nextError: undefined });
        return this;
      },
    };
    errorHandler(error, {}, res, (nextError) => resolve({ res, nextError }));
  });
}

async function withNodeEnv(value, fn) {
  const original = env.NODE_ENV;
  env.NODE_ENV = value;
  try {
    return await fn();
  } finally {
    env.NODE_ENV = original;
  }
}

test('body-parser SyntaxError keeps its 400 status and hides parser internals', async () => {
  const error = Object.assign(new SyntaxError('Unexpected end of JSON input'), { status: 400, body: '{' });
  const { res } = await run(error);
  assert.equal(res.statusCode, 400);
  assert.deepEqual(res.body, { success: false, message: 'Invalid request.' });
});

test('oversized body keeps 413 and returns a generic message', async () => {
  const error = Object.assign(new Error('request entity too large'), { status: 413, type: 'entity.too.large' });
  const { res } = await run(error);
  assert.equal(res.statusCode, 413);
  assert.deepEqual(res.body, { success: false, message: 'Request body is too large.' });
});

test('ApiError keeps its status and message', async () => {
  const { res } = await run(ApiError.notFound('Order not found.'));
  assert.equal(res.statusCode, 404);
  assert.deepEqual(res.body, { success: false, message: 'Order not found.' });
});

test('ZodError maps to 400', async () => {
  const parsed = z.object({ name: z.string() }).safeParse({ name: 1 });
  const { res } = await run(parsed.error);
  assert.equal(res.statusCode, 400);
});

test('unexpected error is generic in production', async () => {
  await withNodeEnv('production', async () => {
    const { res } = await run(new Error('db exploded with secret detail'));
    assert.equal(res.statusCode, 500);
    assert.deepEqual(res.body, { success: false, message: 'Internal server error' });
  });
});

test('unexpected error keeps its message outside production', async () => {
  await withNodeEnv('development', async () => {
    const originalError = console.error;
    console.error = () => {};
    try {
      const { res } = await run(new Error('db exploded'));
      assert.equal(res.statusCode, 500);
      assert.deepEqual(res.body, { success: false, message: 'db exploded' });
    } finally {
      console.error = originalError;
    }
  });
});

test('headers already sent is delegated to the next error handler', async () => {
  const error = new Error('late failure');
  const { res, nextError } = await run(error, { headersSent: true });
  assert.equal(res.statusCode, null);
  assert.equal(res.body, null);
  assert.equal(nextError, error);
});
