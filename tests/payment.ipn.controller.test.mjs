import test, { afterEach, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import mongoose from 'mongoose';

import { env } from '../dist/config/env.js';
import { OrderModel } from '../dist/modules/order/order.model.js';
import { createPaymentRouter } from '../dist/modules/payment/payment.route.js';

// Capture the real fetch before any test replaces globalThis.fetch.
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

async function withIpnServer(fn) {
  const router = createPaymentRouter((_req, _res, next) => next());
  const app = express();
  app.use(router);
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const { port } = server.address();
  try {
    return await fn(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

async function postIpn(baseUrl, fields = {}) {
  const res = await realFetch(`${baseUrl}/ipn`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(fields).toString(),
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { status: res.status, json, text };
}

function mockFetch(handler) {
  const original = globalThis.fetch;
  globalThis.fetch = handler;
  return () => {
    globalThis.fetch = original;
  };
}

function jsonResponse(body, ok = true, status = 200) {
  return { ok, status, async json() { return body; } };
}

test('IPN controller: 200 success for already finalized order', async () => {
  const originalFindOne = OrderModel.findOne;
  OrderModel.findOne = async () => makeOrder({ status: 'confirmed', paymentStatus: 'paid', stockReservationState: 'reserved' });
  try {
    await withIpnServer(async (baseUrl) => {
      const res = await postIpn(baseUrl, { tran_id: 'KH_TEST_1', val_id: 'VAL_1' });
      assert.equal(res.status, 200);
      assert.deepEqual(res.json, { success: true, message: 'Already finalized.' });
    });
  } finally {
    OrderModel.findOne = originalFindOne;
  }
});

test('IPN controller: 200 permanent malformed payload, no mutation', async () => {
  await withIpnServer(async (baseUrl) => {
    const res = await postIpn(baseUrl, {});
    assert.equal(res.status, 200);
    assert.deepEqual(res.json, { success: false, message: 'Missing tran_id or val_id.' });
  });
});

test('IPN controller: 200 order not found', async () => {
  const originalFindOne = OrderModel.findOne;
  OrderModel.findOne = async () => null;
  try {
    await withIpnServer(async (baseUrl) => {
      const res = await postIpn(baseUrl, { tran_id: 'KH_MISSING', val_id: 'VAL_1' });
      assert.equal(res.status, 200);
      assert.deepEqual(res.json, { success: false, message: 'Order not found.' });
    });
  } finally {
    OrderModel.findOne = originalFindOne;
  }
});

test('IPN controller: 502 on gateway/network failure', async () => {
  const originalFindOne = OrderModel.findOne;
  OrderModel.findOne = async () => makeOrder();
  const restoreFetch = mockFetch(async () => {
    throw Object.assign(new Error('network down'), { name: 'TypeError' });
  });
  try {
    await withIpnServer(async (baseUrl) => {
      const res = await postIpn(baseUrl, { tran_id: 'KH_TEST_1', val_id: 'VAL_1' });
      assert.equal(res.status, 502);
      assert.deepEqual(res.json, { success: false, message: 'Temporary validation failure. Please retry IPN.' });
    });
  } finally {
    restoreFetch();
    OrderModel.findOne = originalFindOne;
  }
});

test('IPN controller: 503 on non-definitive validation', async () => {
  const originalFindOne = OrderModel.findOne;
  OrderModel.findOne = async () => makeOrder();
  const restoreFetch = mockFetch(async () => jsonResponse({ status: 'PROCESSING', tran_id: 'KH_TEST_1', val_id: 'VAL_1' }));
  try {
    await withIpnServer(async (baseUrl) => {
      const res = await postIpn(baseUrl, { tran_id: 'KH_TEST_1', val_id: 'VAL_1' });
      assert.equal(res.status, 503);
      assert.deepEqual(res.json, { success: false, message: 'Temporary validation failure. Please retry IPN.' });
    });
  } finally {
    restoreFetch();
    OrderModel.findOne = originalFindOne;
  }
});

test('IPN controller: 504 on gateway timeout', async () => {
  const originalFindOne = OrderModel.findOne;
  OrderModel.findOne = async () => makeOrder();
  const restoreFetch = mockFetch(async () => {
    throw Object.assign(new Error('timeout'), { name: 'AbortError' });
  });
  try {
    await withIpnServer(async (baseUrl) => {
      const res = await postIpn(baseUrl, { tran_id: 'KH_TEST_1', val_id: 'VAL_1' });
      assert.equal(res.status, 504);
      assert.deepEqual(res.json, { success: false, message: 'Temporary validation failure. Please retry IPN.' });
    });
  } finally {
    restoreFetch();
    OrderModel.findOne = originalFindOne;
  }
});

test('IPN controller: 500 unexpected error without leaking internals', async () => {
  const originalFindOne = OrderModel.findOne;
  OrderModel.findOne = async () => {
    throw new Error('db exploded with secret detail');
  };
  try {
    await withIpnServer(async (baseUrl) => {
      const res = await postIpn(baseUrl, { tran_id: 'KH_TEST_1', val_id: 'VAL_1' });
      assert.equal(res.status, 500);
      assert.deepEqual(res.json, { success: false, message: 'IPN processing failed.' });
      assert.doesNotMatch(res.text, /db exploded|secret detail/);
    });
  } finally {
    OrderModel.findOne = originalFindOne;
  }
});
