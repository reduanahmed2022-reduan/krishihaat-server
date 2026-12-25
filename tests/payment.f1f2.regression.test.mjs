import test, { afterEach, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';

import { env } from '../dist/config/env.js';
import { OrderModel } from '../dist/modules/order/order.model.js';
import { BatchModel } from '../dist/modules/batch/batch.model.js';
import { PaymentModel } from '../dist/modules/payment/payment.model.js';
import {
  finalizeValidPayment,
  handlePaymentCancel,
  handlePaymentFail,
  handlePaymentIpn,
  handlePaymentSuccess,
} from '../dist/modules/payment/payment.service.js';
import { cancelOrdersForCancelledBatch } from '../dist/modules/batch/batch.service.js';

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
    oUpdateMany: OrderModel.updateMany,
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
  OrderModel.updateMany = impl.oUpdateMany ?? originals.oUpdateMany;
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
    OrderModel.updateMany = originals.oUpdateMany;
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

function riskyCounters() {
  return { orderUpdate: 0, claim: 0, batch: 0, paymentUpsert: 0, paymentCreate: 0, fetch: 0 };
}

function riskyMocks(calls) {
  return {
    oFindOne: async () => makeOrder(),
    oFindById: async () => makeOrder(),
    oUpdateOne: async (_filter, update) => {
      calls.orderUpdate += 1;
      if (update?.$set?.paymentReview) calls.review = update.$set.paymentReview;
      return { modifiedCount: 1 };
    },
    oFindOneAndUpdate: async () => { calls.claim += 1; return null; },
    bFindOneAndUpdate: async () => { calls.batch += 1; return null; },
    bFindOne: () => ({ select: async () => null }),
    pUpdateOne: async () => { calls.paymentUpsert += 1; return {}; },
    pFindOne: async () => null,
    pCreate: async () => { calls.paymentCreate += 1; return {}; },
  };
}

// ---------------------------------------------------------------------------
// F2: risky VALID transactions must never be represented as successful.
// ---------------------------------------------------------------------------

test('F2: risky VALID success callback => pending review redirect, no mutation/reserve', async () => {
  const calls = riskyCounters();
  const restoreModels = mockModels(riskyMocks(calls));
  const restoreFetch = mockFetch(async () => {
    calls.fetch += 1;
    return jsonResponse(makeValidValidation({ risk_level: '1', risk_title: 'Risk' }));
  });
  try {
    const result = await handlePaymentSuccess({ tran_id: 'KH_TEST_1', val_id: 'VAL_1' });
    assert.match(result.redirectUrl, /\/payment\/pending\?tranId=KH_TEST_1$/);
    assert.doesNotMatch(result.redirectUrl, /\/payment\/success/);
    assert.deepEqual(
      { ...calls, review: undefined },
      { orderUpdate: 1, claim: 0, batch: 0, paymentUpsert: 0, paymentCreate: 0, fetch: 1, review: undefined },
    );
    assert.equal(calls.review?.status, 'pending');
    assert.equal(calls.review?.tranId, 'KH_TEST_1');
    assert.equal(calls.review?.valId, 'VAL_1');
  } finally {
    restoreFetch();
    restoreModels();
  }
});

test('F2: risky VALID fail callback => pending review redirect, no mutation/reserve', async () => {
  const calls = riskyCounters();
  const restoreModels = mockModels(riskyMocks(calls));
  const restoreFetch = mockFetch(async () => {
    calls.fetch += 1;
    return jsonResponse(makeValidValidation({ risk_level: '1' }));
  });
  try {
    const result = await handlePaymentFail({ tran_id: 'KH_TEST_1', val_id: 'VAL_1' });
    assert.match(result.redirectUrl, /\/payment\/pending\?tranId=KH_TEST_1$/);
    assert.doesNotMatch(result.redirectUrl, /\/payment\/success/);
    assert.equal(calls.orderUpdate, 1);
    assert.equal(calls.claim, 0);
    assert.equal(calls.batch, 0);
    assert.equal(calls.paymentCreate, 0);
    assert.equal(calls.paymentUpsert, 0);
    assert.equal(calls.fetch, 1); // single validation result reused (F3)
  } finally {
    restoreFetch();
    restoreModels();
  }
});

test('F2: risky VALID cancel callback => pending review redirect, no mutation/reserve', async () => {
  const calls = riskyCounters();
  const restoreModels = mockModels(riskyMocks(calls));
  const restoreFetch = mockFetch(async () => {
    calls.fetch += 1;
    return jsonResponse(makeValidValidation({ risk_level: '1' }));
  });
  try {
    const result = await handlePaymentCancel({ tran_id: 'KH_TEST_1', val_id: 'VAL_1' });
    assert.match(result.redirectUrl, /\/payment\/pending\?tranId=KH_TEST_1$/);
    assert.doesNotMatch(result.redirectUrl, /\/payment\/success/);
    assert.equal(calls.orderUpdate, 1);
    assert.equal(calls.claim, 0);
    assert.equal(calls.batch, 0);
    assert.equal(calls.paymentCreate, 0);
    assert.equal(calls.paymentUpsert, 0);
  } finally {
    restoreFetch();
    restoreModels();
  }
});

test('F2: risky VALID IPN => accepted without mutation/reserve or successful payment record', async () => {
  const calls = riskyCounters();
  const restoreModels = mockModels(riskyMocks(calls));
  const restoreFetch = mockFetch(async () => {
    calls.fetch += 1;
    return jsonResponse(makeValidValidation({ risk_level: '1' }));
  });
  try {
    const result = await handlePaymentIpn({ tran_id: 'KH_TEST_1', val_id: 'VAL_1' });
    assert.equal(result.ok, true);
    assert.equal(calls.orderUpdate, 1);
    assert.equal(calls.claim, 0);
    assert.equal(calls.batch, 0);
    assert.equal(calls.paymentCreate, 0);
    assert.equal(calls.paymentUpsert, 0);
  } finally {
    restoreFetch();
    restoreModels();
  }
});

// ---------------------------------------------------------------------------
// F1: claim-before-reservation crash window is recoverable and idempotent.
// ---------------------------------------------------------------------------

function makeCrashState() {
  const state = { status: 'confirmed', paymentStatus: 'paid', stockReservationState: 'pending' };
  return {
    state,
    current: () => makeOrder({ ...state }),
  };
}

test('F1: success callback recovers paid/confirmed/pending claim crash without re-claiming', async () => {
  const { state, current } = makeCrashState();
  const calls = { decrements: 0, claims: 0, fetch: 0 };
  const restoreModels = mockModels({
    oFindOne: async () => current(),
    oFindById: async () => current(),
    oUpdateOne: async (_filter, update) => {
      Object.assign(state, update.$set ?? {});
      return { modifiedCount: 1 };
    },
    oFindOneAndUpdate: async () => { calls.claims += 1; return null; },
    bFindOneAndUpdate: async () => { calls.decrements += 1; return { _id: BATCH_ID }; },
    bFindOne: () => ({ select: async () => null }),
    pUpdateOne: async () => { throw new Error('payment upsert must not run during recovery'); },
    pFindOne: async () => null,
    pCreate: async () => { throw new Error('payment create must not run during recovery'); },
  });
  const restoreFetch = mockFetch(async () => { calls.fetch += 1; throw new Error('gateway must not be called'); });
  try {
    const result = await handlePaymentSuccess({ tran_id: 'KH_TEST_1', val_id: 'VAL_1', value_a: String(ORDER_ID) });
    assert.match(result.redirectUrl, /\/payment\/success\?tranId=KH_TEST_1$/);
    assert.equal(calls.decrements, 1);
    assert.equal(calls.claims, 0);
    assert.equal(calls.fetch, 0);
    assert.equal(state.stockReservationState, 'reserved');
    assert.equal(state.paymentStatus, 'paid');
  } finally {
    restoreFetch();
    restoreModels();
  }
});

test('F1: IPN retry recovers paid/confirmed/pending claim crash without gateway call', async () => {
  const { state, current } = makeCrashState();
  const calls = { decrements: 0, claims: 0, fetch: 0 };
  const restoreModels = mockModels({
    oFindOne: async () => current(),
    oFindById: async () => current(),
    oUpdateOne: async (_filter, update) => {
      Object.assign(state, update.$set ?? {});
      return { modifiedCount: 1 };
    },
    oFindOneAndUpdate: async () => { calls.claims += 1; return null; },
    bFindOneAndUpdate: async () => { calls.decrements += 1; return { _id: BATCH_ID }; },
    bFindOne: () => ({ select: async () => null }),
    pUpdateOne: async () => ({}),
    pFindOne: async () => null,
    pCreate: async () => ({}),
  });
  const restoreFetch = mockFetch(async () => { calls.fetch += 1; throw new Error('gateway must not be called'); });
  try {
    const result = await handlePaymentIpn({ tran_id: 'KH_TEST_1', val_id: 'VAL_1', value_a: String(ORDER_ID) });
    assert.equal(result.ok, true);
    assert.equal(calls.decrements, 1);
    assert.equal(calls.claims, 0);
    assert.equal(calls.fetch, 0);
    assert.equal(state.stockReservationState, 'reserved');
  } finally {
    restoreFetch();
    restoreModels();
  }
});

test('F1: dispatched paid order with pending marker still reserves stock', async () => {
  const state = { status: 'dispatched', paymentStatus: 'paid', stockReservationState: 'pending' };
  let decrements = 0;
  const current = () => makeOrder({ ...state });
  const restoreModels = mockModels({
    oFindById: async () => current(),
    oUpdateOne: async (_filter, update) => {
      Object.assign(state, update.$set ?? {});
      return { modifiedCount: 1 };
    },
    bFindOneAndUpdate: async () => { decrements += 1; return { _id: BATCH_ID }; },
    bFindOne: () => ({ select: async () => null }),
  });
  try {
    const result = await finalizeValidPayment(current());
    assert.match(result.redirectUrl, /\/payment\/success\?tranId=KH_TEST_1$/);
    assert.equal(decrements, 1);
    assert.equal(state.stockReservationState, 'reserved');
    assert.equal(state.paymentStatus, 'paid');
  } finally {
    restoreModels();
  }
});

test('F1: released marker is repaired to reserved when the batch actually holds the reservation', async () => {
  const state = { status: 'cancelled', paymentStatus: 'refund_pending', stockReservationState: 'released' };
  let decrements = 0;
  const restoreModels = mockModels({
    oFindById: async () => makeOrder({ ...state }),
    oUpdateOne: async (_filter, update) => {
      Object.assign(state, update.$set ?? {});
      return { modifiedCount: 1 };
    },
    bFindOneAndUpdate: async () => { decrements += 1; return null; },
    bFindOne: () => ({ select: async () => ({ _id: BATCH_ID }) }),
  });
  try {
    const result = await finalizeValidPayment(makeOrder({ ...state }));
    assert.match(result.redirectUrl, /\/payment\/success\?tranId=KH_TEST_1$/);
    assert.equal(decrements, 0);
    assert.equal(state.stockReservationState, 'reserved');
  } finally {
    restoreModels();
  }
});

test('F1: insufficient stock after VALID gateway validation => refund_pending/released, single decrement attempt', async () => {
  const state = { status: 'pending', paymentStatus: 'unpaid', stockReservationState: undefined };
  const calls = { decrements: 0, claims: 0, upserts: 0 };
  const current = () => makeOrder({ ...state });
  const restoreModels = mockModels({
    oFindOne: async () => current(),
    oFindById: async () => current(),
    oFindOneAndUpdate: async () => {
      calls.claims += 1;
      state.status = 'confirmed';
      state.paymentStatus = 'paid';
      state.stockReservationState = 'pending';
      return current();
    },
    oUpdateOne: async (_filter, update) => {
      Object.assign(state, update.$set ?? {});
      return { modifiedCount: 1 };
    },
    bFindOneAndUpdate: async () => { calls.decrements += 1; return null; },
    bFindOne: () => ({ select: async () => null }),
    pUpdateOne: async () => { calls.upserts += 1; return {}; },
    pFindOne: async () => null,
    pCreate: async () => ({}),
  });
  const restoreFetch = mockFetch(async () => jsonResponse(makeValidValidation()));
  try {
    const result = await handlePaymentSuccess({ tran_id: 'KH_TEST_1', val_id: 'VAL_1' });
    assert.match(result.redirectUrl, /\/payment\/success\?tranId=KH_TEST_1$/);
    assert.equal(calls.claims, 1);
    assert.equal(calls.decrements, 1);
    assert.equal(calls.upserts, 1);
    assert.equal(state.status, 'cancelled');
    assert.equal(state.paymentStatus, 'refund_pending');
    assert.equal(state.stockReservationState, 'released');
  } finally {
    restoreFetch();
    restoreModels();
  }
});

test('F1: batch cancellation while reservation is pending => marker released, finalize does not decrement', async () => {
  const state = { status: 'cancelled', paymentStatus: 'refund_pending', stockReservationState: 'pending' };
  let decrements = 0;
  const restoreModels = mockModels({
    oFindById: async () => makeOrder({ ...state }),
    oUpdateOne: async (_filter, update) => {
      Object.assign(state, update.$set ?? {});
      return { modifiedCount: 1 };
    },
    oFindOneAndUpdate: async () => null,
    bFindOneAndUpdate: async () => { decrements += 1; return null; },
    bFindOne: () => ({ select: async () => null }),
  });
  try {
    const result = await finalizeValidPayment(makeOrder({ ...state }));
    assert.match(result.redirectUrl, /\/payment\/success\?tranId=KH_TEST_1$/);
    assert.equal(decrements, 0);
    assert.equal(state.stockReservationState, 'released');
    assert.equal(state.paymentStatus, 'refund_pending');
  } finally {
    restoreModels();
  }
});

test('F1: batch cancellation after stock reserved => marker stays reserved, finalize does not decrement again', async () => {
  const state = { status: 'cancelled', paymentStatus: 'refund_pending', stockReservationState: 'reserved' };
  let decrements = 0;
  const restoreModels = mockModels({
    oFindById: async () => makeOrder({ ...state }),
    oUpdateOne: async (_filter, update) => {
      Object.assign(state, update.$set ?? {});
      return { modifiedCount: 1 };
    },
    oFindOneAndUpdate: async () => null,
    bFindOneAndUpdate: async () => { decrements += 1; return null; },
    bFindOne: () => ({ select: async () => null }),
  });
  try {
    const result = await finalizeValidPayment(makeOrder({ ...state }));
    assert.match(result.redirectUrl, /\/payment\/success\?tranId=KH_TEST_1$/);
    assert.equal(decrements, 0);
    assert.equal(state.stockReservationState, 'reserved');
  } finally {
    restoreModels();
  }
});

test('F1: batch cancel helper releases pending reservations that never took stock', async () => {
  const updates = [];
  const restoreModels = mockModels({
    oUpdateMany: async (filter, update) => { updates.push({ filter, update }); return { modifiedCount: 1 }; },
  });
  try {
    await cancelOrdersForCancelledBatch(BATCH_ID, []);
    assert.equal(updates.length, 5);

    const reservedUpdate = updates.find((entry) => entry.update.$set?.stockReservationState === 'reserved');
    const releasedUpdate = updates.find((entry) => entry.update.$set?.stockReservationState === 'released');
    assert.deepEqual(reservedUpdate.filter._id.$in, []);
    assert.deepEqual(releasedUpdate.filter._id.$nin, []);

    const unpaidUpdate = updates.find((entry) => entry.filter.paymentStatus === 'unpaid');
    assert.equal(unpaidUpdate.update.$set.status, 'cancelled');
    assert.equal(unpaidUpdate.update.$set.paymentStatus, undefined);

    const paidCancel = updates.find(
      (entry) => entry.filter.paymentStatus === 'paid' && entry.update.$set?.status === 'cancelled' && entry.update.$set.stockReservationState === undefined,
    );
    assert.equal(paidCancel.update.$set.paymentStatus, 'refund_pending');
  } finally {
    restoreModels();
  }
});

test('F1: batch cancel helper keeps reserved marker for orders whose stock was taken', async () => {
  const updates = [];
  const restoreModels = mockModels({
    oUpdateMany: async (filter, update) => { updates.push({ filter, update }); return { modifiedCount: 1 }; },
  });
  try {
    await cancelOrdersForCancelledBatch(BATCH_ID, [ORDER_ID]);
    const reservedUpdate = updates.find((entry) => entry.update.$set?.stockReservationState === 'reserved');
    const releasedUpdate = updates.find((entry) => entry.update.$set?.stockReservationState === 'released');
    assert.deepEqual(reservedUpdate.filter._id.$in, [ORDER_ID]);
    assert.deepEqual(releasedUpdate.filter._id.$nin, [ORDER_ID]);
  } finally {
    restoreModels();
  }
});

test('F1: legacy paid/confirmed order without marker keeps finalized behavior (no auto-reserve)', async () => {
  let claims = 0;
  let decrements = 0;
  const restoreModels = mockModels({
    oFindById: async () => makeOrder({ status: 'confirmed', paymentStatus: 'paid', stockReservationState: undefined }),
    oFindOneAndUpdate: async () => { claims += 1; return null; },
    bFindOneAndUpdate: async () => { decrements += 1; return { _id: BATCH_ID }; },
    bFindOne: () => ({ select: async () => null }),
    oUpdateOne: async () => ({ modifiedCount: 1 }),
  });
  try {
    const result = await finalizeValidPayment(makeOrder({ status: 'confirmed', paymentStatus: 'paid' }));
    assert.match(result.redirectUrl, /\/payment\/success\?tranId=KH_TEST_1$/);
    assert.equal(claims, 0);
    assert.equal(decrements, 0);
  } finally {
    restoreModels();
  }
});
