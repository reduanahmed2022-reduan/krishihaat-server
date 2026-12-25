import test from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';

import { env } from '../dist/config/env.js';
import { OrderModel } from '../dist/modules/order/order.model.js';
import { BatchModel } from '../dist/modules/batch/batch.model.js';
import { PaymentModel } from '../dist/modules/payment/payment.model.js';
import {
  handlePaymentSuccess,
  handlePaymentFail,
  handlePaymentCancel,
  handlePaymentIpn,
} from '../dist/modules/payment/payment.service.js';

function makeOrder(overrides = {}) {
  return {
    _id: new mongoose.Types.ObjectId('65f100000000000000000001'),
    batchId: new mongoose.Types.ObjectId('65f100000000000000000002'),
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

function mockModels(impl = {}) {
  const originals = {
    oFindOne: OrderModel.findOne,
    oFindById: OrderModel.findById,
    oUpdateOne: OrderModel.updateOne,
    oFindOneAndUpdate: OrderModel.findOneAndUpdate,
    bFindOneAndUpdate: BatchModel.findOneAndUpdate,
    bFindOne: BatchModel.findOne,
    pUpdateOne: PaymentModel.updateOne,
    pFindOne: PaymentModel.findOne,
    pCreate: PaymentModel.create,
  };
  OrderModel.findOne = impl.oFindOne ?? originals.oFindOne;
  OrderModel.findById = impl.oFindById ?? originals.oFindById;
  OrderModel.updateOne = impl.oUpdateOne ?? originals.oUpdateOne;
  OrderModel.findOneAndUpdate = impl.oFindOneAndUpdate ?? originals.oFindOneAndUpdate;
  BatchModel.findOneAndUpdate = impl.bFindOneAndUpdate ?? originals.bFindOneAndUpdate;
  BatchModel.findOne = impl.bFindOne ?? originals.bFindOne;
  PaymentModel.updateOne = impl.pUpdateOne ?? originals.pUpdateOne;
  PaymentModel.findOne = impl.pFindOne ?? originals.pFindOne;
  PaymentModel.create = impl.pCreate ?? originals.pCreate;
  return () => Object.assign(OrderModel, {
    findOne: originals.oFindOne, findById: originals.oFindById, updateOne: originals.oUpdateOne, findOneAndUpdate: originals.oFindOneAndUpdate,
  }) && Object.assign(BatchModel, { findOneAndUpdate: originals.bFindOneAndUpdate, findOne: originals.bFindOne })
    && Object.assign(PaymentModel, { updateOne: originals.pUpdateOne, findOne: originals.pFindOne, create: originals.pCreate });
}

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

function mockFetch(handler) {
  const original = globalThis.fetch;
  globalThis.fetch = handler;
  return () => { globalThis.fetch = original; };
}

function jsonResponse(body, ok = true, status = 200) {
  return { ok, status, async json() { return body; } };
}

function makeValidValidation(overrides = {}) {
  return {
    status: 'VALID',
    tran_id: 'KH_TEST_1',
    val_id: 'VAL_1',
    amount: '500.00',
    currency: 'BDT',
    currency_type: 'BDT',
    currency_amount: '500.00',
    card_type: 'VISA',
    risk_level: '0',
    ...overrides,
  };
}

test('success callback + retryable validation error => pending redirect, no mutation', async () => {
  const restoreEnv = mockEnv();
  const calls = { orderUpdate: 0, orderFindOneAndUpdate: 0, batchUpdate: 0, paymentUpsert: 0, paymentCreate: 0 };
  const restoreModels = mockModels({
    oFindOne: async () => makeOrder(),
    oFindById: async () => makeOrder(),
    oUpdateOne: async () => { calls.orderUpdate += 1; return { modifiedCount: 1 }; },
    oFindOneAndUpdate: async () => { calls.orderFindOneAndUpdate += 1; return null; },
    bFindOneAndUpdate: async () => { calls.batchUpdate += 1; return null; },
    bFindOne: () => ({ select: async () => null }),
    pUpdateOne: async () => { calls.paymentUpsert += 1; return {}; },
    pFindOne: async () => null,
    pCreate: async () => { calls.paymentCreate += 1; return {}; },
  });
  const restoreFetch = mockFetch(async () => { throw Object.assign(new Error('network down'), { name: 'TypeError' }); });
  try {
    const result = await handlePaymentSuccess({ tran_id: 'KH_TEST_1', val_id: 'VAL_1' });
    assert.equal(result.redirectUrl, 'http://localhost:3000/payment/pending?tranId=KH_TEST_1');
    assert.deepEqual(calls, { orderUpdate: 0, orderFindOneAndUpdate: 0, batchUpdate: 0, paymentUpsert: 0, paymentCreate: 0 });
  } finally {
    restoreFetch(); restoreModels(); restoreEnv();
  }
});

test('fail callback + retryable validation error => pending redirect, no mutation', async () => {
  const restoreEnv = mockEnv();
  const calls = { orderUpdate: 0, paymentCreate: 0 };
  const restoreModels = mockModels({
    oFindOne: async () => makeOrder(),
    oUpdateOne: async () => { calls.orderUpdate += 1; return { modifiedCount: 1 }; },
    pFindOne: async () => null,
    pCreate: async () => { calls.paymentCreate += 1; return {}; },
  });
  const restoreFetch = mockFetch(async () => { throw Object.assign(new Error('timeout'), { name: 'AbortError' }); });
  try {
    const result = await handlePaymentFail({ tran_id: 'KH_TEST_1', val_id: 'VAL_1' });
    assert.equal(result.redirectUrl, 'http://localhost:3000/payment/pending?tranId=KH_TEST_1');
    assert.deepEqual(calls, { orderUpdate: 0, paymentCreate: 0 });
  } finally {
    restoreFetch(); restoreModels(); restoreEnv();
  }
});

test('cancel callback + retryable validation error => pending redirect, no mutation', async () => {
  const restoreEnv = mockEnv();
  const calls = { orderUpdate: 0, paymentCreate: 0 };
  const restoreModels = mockModels({
    oFindOne: async () => makeOrder(),
    oUpdateOne: async () => { calls.orderUpdate += 1; return { modifiedCount: 1 }; },
    pFindOne: async () => null,
    pCreate: async () => { calls.paymentCreate += 1; return {}; },
  });
  const restoreFetch = mockFetch(async () => { throw Object.assign(new Error('network down'), { name: 'TypeError' }); });
  try {
    const result = await handlePaymentCancel({ tran_id: 'KH_TEST_1', val_id: 'VAL_1' });
    assert.equal(result.redirectUrl, 'http://localhost:3000/payment/pending?tranId=KH_TEST_1');
    assert.deepEqual(calls, { orderUpdate: 0, paymentCreate: 0 });
  } finally {
    restoreFetch(); restoreModels(); restoreEnv();
  }
});

test('definitive VALID behavior remains unchanged (success callback finalizes)', async () => {
  const restoreEnv = mockEnv();
  const order = makeOrder({ status: 'pending', paymentStatus: 'unpaid' });
  const calls = { paymentUpsert: 0, claim: 0, reserve: 0 };
  const restoreModels = mockModels({
    oFindOne: async () => ({ ...order }),
    oFindById: async () => ({ ...order }),
    oFindOneAndUpdate: async () => { calls.claim += 1; return { ...order, status: 'confirmed', paymentStatus: 'paid', stockReservationState: 'pending' }; },
    oUpdateOne: async () => ({ modifiedCount: 1 }),
    bFindOneAndUpdate: async () => { calls.reserve += 1; return { _id: order.batchId }; },
    bFindOne: () => ({ select: async () => null }),
    pUpdateOne: async () => { calls.paymentUpsert += 1; return {}; },
    pFindOne: async () => null,
    pCreate: async () => ({}),
  });
  const restoreFetch = mockFetch(async () => jsonResponse(makeValidValidation()));
  try {
    const result = await handlePaymentSuccess({ tran_id: 'KH_TEST_1', val_id: 'VAL_1' });
    assert.equal(result.redirectUrl, 'http://localhost:3000/payment/success?tranId=KH_TEST_1');
    assert.equal(calls.paymentUpsert, 1);
    assert.equal(calls.claim, 1);
    assert.equal(calls.reserve, 1);
  } finally {
    restoreFetch(); restoreModels(); restoreEnv();
  }
});

test('definitive INVALID behavior remains unchanged (success callback marks failed)', async () => {
  const restoreEnv = mockEnv();
  const order = makeOrder({ status: 'pending', paymentStatus: 'unpaid' });
  const calls = { orderUpdate: 0, paymentCreate: 0, paymentUpsert: 0 };
  const restoreModels = mockModels({
    oFindOne: async () => ({ ...order }),
    oFindById: async () => ({ ...order }),
    oUpdateOne: async () => { calls.orderUpdate += 1; return { modifiedCount: 1 }; },
    oFindOneAndUpdate: async () => null,
    pFindOne: async () => null,
    pCreate: async () => { calls.paymentCreate += 1; return {}; },
    pUpdateOne: async () => { calls.paymentUpsert += 1; return {}; },
  });
  const restoreFetch = mockFetch(async () => jsonResponse({ status: 'FAILED', tran_id: 'KH_TEST_1', val_id: 'VAL_1' }));
  try {
    const result = await handlePaymentSuccess({ tran_id: 'KH_TEST_1', val_id: 'VAL_1' });
    assert.equal(result.redirectUrl, 'http://localhost:3000/payment/fail?tranId=KH_TEST_1');
    assert.equal(calls.orderUpdate >= 1, true);
    assert.equal(calls.paymentCreate, 1);
    assert.equal(calls.paymentUpsert, 0);
  } finally {
    restoreFetch(); restoreModels(); restoreEnv();
  }
});

test('IPN retryable validation still throws non-2xx/503', async () => {
  const restoreEnv = mockEnv();
  const restoreModels = mockModels({
    oFindOne: async () => makeOrder(),
  });
  const restoreFetch = mockFetch(async () => { throw Object.assign(new Error('network down'), { name: 'TypeError' }); });
  try {
    await assert.rejects(
      () => handlePaymentIpn({ tran_id: 'KH_TEST_1', val_id: 'VAL_1' }),
      (err) => err?.retryable === true && err?.statusCode === 502,
    );
  } finally {
    restoreFetch(); restoreModels(); restoreEnv();
  }
});

test('unexpected non-retryable errors are not swallowed (success callback)', async () => {
  const restoreEnv = mockEnv();
  const restoreModels = mockModels({
    oFindOne: async () => { throw new Error('db exploded'); },
  });
  const restoreFetch = mockFetch(async () => jsonResponse(makeValidValidation()));
  try {
    await assert.rejects(
      () => handlePaymentSuccess({ tran_id: 'KH_TEST_1', val_id: 'VAL_1' }),
      (err) => err instanceof Error && err.message === 'db exploded',
    );
  } finally {
    restoreFetch(); restoreModels(); restoreEnv();
  }
});

test('missing val_id in browser callbacks => pending redirect, no mutation', async () => {
  const restoreEnv = mockEnv();
  const calls = { orderUpdate: 0, orderFindOneAndUpdate: 0, batchUpdate: 0, paymentUpsert: 0, paymentCreate: 0, fetch: 0 };
  const restoreModels = mockModels({
    oFindOne: async () => makeOrder(),
    oFindById: async () => makeOrder(),
    oUpdateOne: async () => { calls.orderUpdate += 1; return { modifiedCount: 1 }; },
    oFindOneAndUpdate: async () => { calls.orderFindOneAndUpdate += 1; return null; },
    bFindOneAndUpdate: async () => { calls.batchUpdate += 1; return null; },
    bFindOne: () => ({ select: async () => null }),
    pUpdateOne: async () => { calls.paymentUpsert += 1; return {}; },
    pFindOne: async () => null,
    pCreate: async () => { calls.paymentCreate += 1; return {}; },
  });
  const restoreFetch = mockFetch(async () => { calls.fetch += 1; throw new Error('fetch should not be called'); });
  try {
    const success = await handlePaymentSuccess({ tran_id: 'KH_TEST_1' });
    const fail = await handlePaymentFail({ tran_id: 'KH_TEST_1' });
    const cancel = await handlePaymentCancel({ tran_id: 'KH_TEST_1' });
    assert.equal(success.redirectUrl, 'http://localhost:3000/payment/pending?tranId=KH_TEST_1');
    assert.equal(fail.redirectUrl, 'http://localhost:3000/payment/pending?tranId=KH_TEST_1');
    assert.equal(cancel.redirectUrl, 'http://localhost:3000/payment/pending?tranId=KH_TEST_1');
    assert.deepEqual(calls, { orderUpdate: 0, orderFindOneAndUpdate: 0, batchUpdate: 0, paymentUpsert: 0, paymentCreate: 0, fetch: 0 });
  } finally {
    restoreFetch(); restoreModels(); restoreEnv();
  }
});

test('non-definitive validation status => pending redirect, no mutation', async () => {
  const restoreEnv = mockEnv();
  const calls = { orderUpdate: 0, orderFindOneAndUpdate: 0, batchUpdate: 0, paymentUpsert: 0, paymentCreate: 0 };
  const restoreModels = mockModels({
    oFindOne: async () => makeOrder(),
    oFindById: async () => makeOrder(),
    oUpdateOne: async () => { calls.orderUpdate += 1; return { modifiedCount: 1 }; },
    oFindOneAndUpdate: async () => { calls.orderFindOneAndUpdate += 1; return null; },
    bFindOneAndUpdate: async () => { calls.batchUpdate += 1; return null; },
    bFindOne: () => ({ select: async () => null }),
    pUpdateOne: async () => { calls.paymentUpsert += 1; return {}; },
    pFindOne: async () => null,
    pCreate: async () => { calls.paymentCreate += 1; return {}; },
  });
  const restoreFetch = mockFetch(async () => jsonResponse({ status: 'PROCESSING', tran_id: 'KH_TEST_1', val_id: 'VAL_1' }));
  try {
    const success = await handlePaymentSuccess({ tran_id: 'KH_TEST_1', val_id: 'VAL_1' });
    const fail = await handlePaymentFail({ tran_id: 'KH_TEST_1', val_id: 'VAL_1' });
    const cancel = await handlePaymentCancel({ tran_id: 'KH_TEST_1', val_id: 'VAL_1' });
    assert.equal(success.redirectUrl, 'http://localhost:3000/payment/pending?tranId=KH_TEST_1');
    assert.equal(fail.redirectUrl, 'http://localhost:3000/payment/pending?tranId=KH_TEST_1');
    assert.equal(cancel.redirectUrl, 'http://localhost:3000/payment/pending?tranId=KH_TEST_1');
    assert.deepEqual(calls, { orderUpdate: 0, orderFindOneAndUpdate: 0, batchUpdate: 0, paymentUpsert: 0, paymentCreate: 0 });
  } finally {
    restoreFetch(); restoreModels(); restoreEnv();
  }
});

test('missing tran_id in fail/cancel callbacks => neutral pending redirect, no mutation', async () => {
  const restoreEnv = mockEnv();
  const calls = { orderFindOne: 0, orderUpdate: 0, paymentCreate: 0, fetch: 0 };
  const restoreModels = mockModels({
    oFindOne: async () => { calls.orderFindOne += 1; return makeOrder(); },
    oUpdateOne: async () => { calls.orderUpdate += 1; return { modifiedCount: 1 }; },
    pFindOne: async () => null,
    pCreate: async () => { calls.paymentCreate += 1; return {}; },
  });
  const restoreFetch = mockFetch(async () => { calls.fetch += 1; throw new Error('fetch should not be called'); });
  try {
    const fail = await handlePaymentFail({ val_id: 'VAL_1' });
    const cancel = await handlePaymentCancel({ val_id: 'VAL_1' });
    assert.equal(fail.redirectUrl, 'http://localhost:3000/payment/pending');
    assert.equal(cancel.redirectUrl, 'http://localhost:3000/payment/pending');
    assert.deepEqual(calls, { orderFindOne: 0, orderUpdate: 0, paymentCreate: 0, fetch: 0 });
  } finally {
    restoreFetch(); restoreModels(); restoreEnv();
  }
});

test('missing tran_id in success callback => neutral pending redirect, no mutation/fetch', async () => {
  const restoreEnv = mockEnv();
  const calls = { orderFindOne: 0, orderFindById: 0, orderUpdate: 0, orderFindOneAndUpdate: 0, batchUpdate: 0, batchFindOne: 0, paymentUpsert: 0, paymentFindOne: 0, paymentCreate: 0, fetch: 0 };
  const restoreModels = mockModels({
    oFindOne: async () => { calls.orderFindOne += 1; return makeOrder(); },
    oFindById: async () => { calls.orderFindById += 1; return makeOrder(); },
    oUpdateOne: async () => { calls.orderUpdate += 1; return { modifiedCount: 1 }; },
    oFindOneAndUpdate: async () => { calls.orderFindOneAndUpdate += 1; return null; },
    bFindOneAndUpdate: async () => { calls.batchUpdate += 1; return null; },
    bFindOne: () => { calls.batchFindOne += 1; return { select: async () => null }; },
    pUpdateOne: async () => { calls.paymentUpsert += 1; return {}; },
    pFindOne: async () => { calls.paymentFindOne += 1; return null; },
    pCreate: async () => { calls.paymentCreate += 1; return {}; },
  });
  const restoreFetch = mockFetch(async () => { calls.fetch += 1; throw new Error('fetch should not be called'); });
  try {
    const missingBoth = await handlePaymentSuccess({});
    const missingTranIdWithValId = await handlePaymentSuccess({ val_id: 'VAL_1' });
    assert.equal(missingBoth.redirectUrl, 'http://localhost:3000/payment/pending');
    assert.equal(missingTranIdWithValId.redirectUrl, 'http://localhost:3000/payment/pending');
    assert.deepEqual(calls, {
      orderFindOne: 0,
      orderFindById: 0,
      orderUpdate: 0,
      orderFindOneAndUpdate: 0,
      batchUpdate: 0,
      batchFindOne: 0,
      paymentUpsert: 0,
      paymentFindOne: 0,
      paymentCreate: 0,
      fetch: 0,
    });
  } finally {
    restoreFetch(); restoreModels(); restoreEnv();
  }
});
