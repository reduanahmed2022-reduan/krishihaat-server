import test from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';

import { createVerifyToken } from '../dist/middlewares/verifyToken.js';

function makeReq(token = 'token') {
  return {
    header: (name) => (name === 'authorization' ? `Bearer ${token}` : undefined),
  };
}

function run(middleware, req) {
  return new Promise((resolve, reject) => {
    middleware(req, {}, (error) => (error ? reject(error) : resolve(req)));
  });
}

function withDb(findOne) {
  const original = mongoose.connection.db;
  mongoose.connection.db = { collection: () => ({ findOne }) };
  return () => {
    mongoose.connection.db = original;
  };
}

test('verifyToken resolves identity by sub only and ignores the email claim', async () => {
  let capturedFilter = null;
  const restoreDb = withDb(async (filter) => {
    capturedFilter = filter;
    return {
      _id: new mongoose.Types.ObjectId('65f100000000000000000001'),
      id: 'user_1',
      email: 'real@example.com',
      name: 'Real User',
      role: 'user',
      isVerified: true,
    };
  });
  const auth = {
    api: {
      verifyJWT: async () => ({ payload: { sub: 'user_1', email: 'someone-else@example.com' } }),
    },
  };
  try {
    const req = await run(createVerifyToken(auth), makeReq());
    assert.equal(req.authUser.id, 'user_1');
    assert.equal(req.authUser.email, 'real@example.com');
    assert.deepEqual(capturedFilter.$or, [{ id: 'user_1' }]);
    assert.equal(capturedFilter.$or.some((clause) => 'email' in clause), false);
  } finally {
    restoreDb();
  }
});

test('verifyToken still supports an ObjectId subject', async () => {
  const sub = '65f100000000000000000009';
  let capturedFilter = null;
  const restoreDb = withDb(async (filter) => {
    capturedFilter = filter;
    return {
      _id: new mongoose.Types.ObjectId(sub),
      email: 'buyer@example.com',
      name: 'Buyer',
      role: 'user',
    };
  });
  const auth = { api: { verifyJWT: async () => ({ payload: { sub } }) } };
  try {
    await run(createVerifyToken(auth), makeReq());
    assert.equal(capturedFilter.$or.length, 2);
    assert.equal(capturedFilter.$or[0]._id.toHexString(), sub);
    assert.deepEqual(capturedFilter.$or[1], { id: sub });
  } finally {
    restoreDb();
  }
});

test('verifyToken rejects when the subject does not resolve to a user', async () => {
  const restoreDb = withDb(async () => null);
  const auth = {
    api: {
      verifyJWT: async () => ({ payload: { sub: 'deleted_user', email: 'reused@example.com' } }),
    },
  };
  try {
    await assert.rejects(
      () => run(createVerifyToken(auth), makeReq()),
      (error) => error?.statusCode === 401,
    );
  } finally {
    restoreDb();
  }
});
