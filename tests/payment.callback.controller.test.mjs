import test, { afterEach, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import mongoose from 'mongoose';

import { env } from '../dist/config/env.js';
import { OrderModel } from '../dist/modules/order/order.model.js';
import { createPaymentRouter } from '../dist/modules/payment/payment.route.js';

// Capture the real fetch before any test could replace globalThis.fetch.
const realFetch = globalThis.fetch;

const ORDER_ID = new mongoose.Types.ObjectId('65f100000000000000000001');
const BATCH_ID = new mongoose.Types.ObjectId('65f100000000000000000002');

function mockEnv() {
  const originals = {
    SSLCOMMERZ_STORE_ID: env.SSLCOMMERZ_STORE_ID,
    SSLCOMMERZ_STORE_PASSWORD: env.SSLCOMMERZ_STORE_PASSWORD,
    SSLCOMMERZ_IS_SANDBOX: env.SSLCOMMERZ_IS_SANDBOX,
    CLIENT_URL: env.CLIENT_URL,
  };
  env.SSLCOMMERZ_STORE_ID = 'test_store';
  env.SSLCOMMERZ_STORE_PASSWORD = 'test_pass';
  env.SSLCOMMERZ_IS_SANDBOX = 'true';
  env.CLIENT_URL = 'http://localhost:3000';
  return () => Object.assign(env, originals);
}

let restoreEnv = null;
beforeEach(() => {
  restoreEnv = mockEnv();
});
afterEach(() => {
  restoreEnv?.();
  restoreEnv = null;
});

function makeOrder(overrides = {}) {
  return {
    _id: ORDER_ID,
    batchId: BATCH_ID,
    tranId: 'KH_TEST_1',
    quantityKg: 5,
    totalAmount: 500,
    buyerEmail: 'buyer@example.com',
    operatorEmail: 'op@example.com',
    cropName: 'Rice',
    status: 'pending',
    paymentStatus: 'unpaid',
    stockReservationState: undefined,
    ...overrides,
  };
}

async function withServer(fn) {
  const router = createPaymentRouter((_req, _res, next) => next());
  const app = express();
  app.use(router);
  const server = await new Promise((resolve) => {
    const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
  });
  const { port } = server.address();
  try {
    return await fn(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

async function getCallback(baseUrl, path, query) {
  const url = `${baseUrl}${path}?${new URLSearchParams(query)}`;
  const response = await realFetch(url, { redirect: 'manual' });
  return { status: response.status, location: response.headers.get('location') };
}

test('success callback redirects to pending when the handler throws unexpectedly', async () => {
  const original = OrderModel.findOne;
  OrderModel.findOne = async () => {
    throw new Error('db exploded');
  };
  try {
    await withServer(async (baseUrl) => {
      const result = await getCallback(baseUrl, '/success', { tran_id: 'KH_TEST_1', val_id: 'VAL_1' });
      assert.equal(result.status, 302);
      assert.match(result.location, /\/payment\/pending\?tranId=KH_TEST_1$/);
    });
  } finally {
    OrderModel.findOne = original;
  }
});

test('fail callback redirects to pending when the gateway is not configured', async () => {
  const original = OrderModel.findOne;
  OrderModel.findOne = async () => makeOrder();
  env.SSLCOMMERZ_STORE_ID = '';
  env.SSLCOMMERZ_STORE_PASSWORD = '';
  try {
    await withServer(async (baseUrl) => {
      const result = await getCallback(baseUrl, '/fail', { tran_id: 'KH_TEST_1', val_id: 'VAL_1' });
      assert.equal(result.status, 302);
      assert.match(result.location, /\/payment\/pending\?tranId=KH_TEST_1$/);
    });
  } finally {
    OrderModel.findOne = original;
  }
});

test('success callback without a tran_id still redirects safely on error', async () => {
  const original = OrderModel.findOne;
  OrderModel.findOne = async () => {
    throw new Error('db exploded');
  };
  try {
    await withServer(async (baseUrl) => {
      const result = await getCallback(baseUrl, '/success', {});
      assert.equal(result.status, 302);
      assert.match(result.location, /\/payment\/pending$/);
    });
  } finally {
    OrderModel.findOne = original;
  }
});
