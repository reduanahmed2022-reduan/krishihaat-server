import test, { afterEach, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';

import { env } from '../dist/config/env.js';
import { OrderModel } from '../dist/modules/order/order.model.js';
import { BatchModel } from '../dist/modules/batch/batch.model.js';
import { PaymentModel } from '../dist/modules/payment/payment.model.js';
import {
  handlePaymentIpn,
  handlePaymentSuccess,
} from '../dist/modules/payment/payment.service.js';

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

  return () => {
    OrderModel.findOne = originals.oFindOne;
    OrderModel.findById = originals.oFindById;
    OrderModel.updateOne = originals.oUpdateOne;
    OrderModel.findOneAndUpdate = originals.oFindOneAndUpdate;
    BatchModel.findOneAndUpdate = originals.bFindOneAndUpdate;
    BatchModel.findOne = originals.bFindOne;
    PaymentModel.updateOne = originals.pUpdateOne;
    PaymentModel.findOne = originals.pFindOne;
    PaymentModel.create = originals.pCreate;
  };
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

test('a paid order with an unresolved reservation gets no contradictory FAILED record', async () => {
  let creates = 0;
  let updates = 0;
  const restoreModels = mockModels({
    oFindOne: async () => makeOrder({ status: 'confirmed', paymentStatus: 'paid', stockReservationState: 'pending' }),
    oUpdateOne: async () => {
      updates += 1;
      return { modifiedCount: 0 }; // guarded CAS refuses to touch a paid order
    },
    pFindOne: async () => null,
    pCreate: async () => {
      creates += 1;
      return {};
    },
  });
  const restoreFetch = mockFetch(async () => jsonResponse({ status: 'FAILED', tran_id: 'KH_TEST_1', val_id: 'VAL_1' }));
  try {
    const result = await handlePaymentIpn({ tran_id: 'KH_TEST_1', val_id: 'VAL_1' });
    assert.equal(result.ok, true);
    assert.equal(updates, 1);
    assert.equal(creates, 0);
  } finally {
    restoreFetch();
    restoreModels();
  }
});

test('concurrent negative callbacks create at most one payment record', async () => {
  let updates = 0;
  let creates = 0;
  const restoreModels = mockModels({
    oFindOne: async () => makeOrder({ status: 'pending', paymentStatus: 'unpaid' }),
    oUpdateOne: async () => {
      updates += 1;
      return { modifiedCount: updates === 1 ? 1 : 0 };
    },
    // Always null: proves dedupe comes from the guarded transition, not from a read.
    pFindOne: async () => null,
    pCreate: async () => {
      creates += 1;
      return {};
    },
  });
  const restoreFetch = mockFetch(async () => jsonResponse({ status: 'FAILED', tran_id: 'KH_TEST_1', val_id: 'VAL_1' }));
  try {
    await Promise.all([
      handlePaymentIpn({ tran_id: 'KH_TEST_1', val_id: 'VAL_1' }),
      handlePaymentIpn({ tran_id: 'KH_TEST_1', val_id: 'VAL_1' }),
    ]);
    assert.equal(updates, 2);
    assert.equal(creates, 1);
  } finally {
    restoreFetch();
    restoreModels();
  }
});

function riskyHarness() {
  const calls = { claim: 0, batch: 0, paymentUpsert: 0, paymentCreate: 0, review: undefined };
  const restoreModels = mockModels({
    oFindOne: async () => makeOrder(),
    oFindById: async () => makeOrder(),
    oUpdateOne: async (_filter, update) => {
      if (update?.$set?.paymentReview) calls.review = update.$set.paymentReview;
      return { modifiedCount: 1 };
    },
    oFindOneAndUpdate: async () => {
      calls.claim += 1;
      return null;
    },
    bFindOneAndUpdate: async () => {
      calls.batch += 1;
      return null;
    },
    bFindOne: () => ({ select: async () => null }),
    pUpdateOne: async () => {
      calls.paymentUpsert += 1;
      return {};
    },
    pFindOne: async () => null,
    pCreate: async () => {
      calls.paymentCreate += 1;
      return {};
    },
  });
  return { calls, restoreModels };
}

function makeValidation(overrides = {}) {
  return {
    status: 'VALID',
    tran_id: 'KH_TEST_1',
    val_id: 'VAL_1',
    amount: '500.00',
    currency: 'BDT',
    currency_type: 'BDT',
    currency_amount: '500.00',
    risk_level: '1',
    ...overrides,
  };
}

test('risky VALID with an amount mismatch is kept for review instead of being failed', async () => {
  const { calls, restoreModels } = riskyHarness();
  const restoreFetch = mockFetch(async () => jsonResponse(makeValidation({ amount: '499.00', currency_amount: '499.00' })));
  try {
    const result = await handlePaymentSuccess({ tran_id: 'KH_TEST_1', val_id: 'VAL_1' });
    assert.match(result.redirectUrl, /\/payment\/pending\?tranId=KH_TEST_1$/);
    assert.equal(calls.claim, 0);
    assert.equal(calls.batch, 0);
    assert.equal(calls.paymentUpsert, 0);
    assert.equal(calls.paymentCreate, 0);
    assert.equal(calls.review?.status, 'pending');
  } finally {
    restoreFetch();
    restoreModels();
  }
});

test('risky VALID with a currency mismatch is kept for review instead of being failed', async () => {
  const { calls, restoreModels } = riskyHarness();
  const restoreFetch = mockFetch(async () => jsonResponse(makeValidation({ currency: 'USD', currency_type: 'USD' })));
  try {
    const result = await handlePaymentSuccess({ tran_id: 'KH_TEST_1', val_id: 'VAL_1' });
    assert.match(result.redirectUrl, /\/payment\/pending\?tranId=KH_TEST_1$/);
    assert.equal(calls.claim, 0);
    assert.equal(calls.batch, 0);
    assert.equal(calls.paymentCreate, 0);
    assert.equal(calls.review?.status, 'pending');
  } finally {
    restoreFetch();
    restoreModels();
  }
});

test('UNATTEMPTED remains retryable and mutates nothing', async () => {
  let mutations = 0;
  const restoreModels = mockModels({
    oFindOne: async () => makeOrder(),
    oUpdateOne: async () => {
      mutations += 1;
      return { modifiedCount: 1 };
    },
  });
  const restoreFetch = mockFetch(async () => jsonResponse({ status: 'UNATTEMPTED', tran_id: 'KH_TEST_1', val_id: 'VAL_1' }));
  try {
    await assert.rejects(
      () => handlePaymentIpn({ tran_id: 'KH_TEST_1', val_id: 'VAL_1' }),
      (error) => error?.retryable === true && error?.statusCode === 503,
    );
    assert.equal(mutations, 0);
  } finally {
    restoreFetch();
    restoreModels();
  }
});

test('IPN for an unknown tran_id is reported without mutation', async () => {
  let mutations = 0;
  const restoreModels = mockModels({
    oFindOne: async () => null,
    oUpdateOne: async () => {
      mutations += 1;
      return { modifiedCount: 1 };
    },
  });
  try {
    const result = await handlePaymentIpn({ tran_id: 'KH_UNKNOWN', val_id: 'VAL_1' });
    assert.equal(result.ok, false);
    assert.equal(result.message, 'Order not found.');
    assert.equal(mutations, 0);
  } finally {
    restoreModels();
  }
});
