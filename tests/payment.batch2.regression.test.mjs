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
import {
  cancelOrdersForCancelledBatch,
  changeOperatorBatchStatus,
  updateOperatorBatch,
} from '../dist/modules/batch/batch.service.js';

const ORDER_ID = new mongoose.Types.ObjectId('65f100000000000000000001');
const BATCH_ID = new mongoose.Types.ObjectId('65f100000000000000000002');
const BATCH_ID_HEX = BATCH_ID.toHexString();

const AUTH_OPERATOR = {
  id: 'user_1',
  email: 'op@example.com',
  name: 'Operator',
  role: 'operator',
  farmName: 'Farm',
  isVerified: true,
};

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

function makeBatchDoc(overrides = {}) {
  return {
    _id: BATCH_ID,
    cropId: new mongoose.Types.ObjectId('65f100000000000000000003'),
    cropName: 'Rice',
    category: 'Rice & Grain',
    title: 'Test Batch',
    description: 'Test batch description',
    image: 'https://example.com/x.jpg',
    district: 'Dhaka',
    harvestDate: new Date('2027-01-01'),
    totalKg: 100,
    availableKg: 50,
    pricePerKg: 10,
    minOrderKg: 1,
    deliveryCharge: 0,
    status: 'open',
    operatorName: 'Operator',
    operatorEmail: 'op@example.com',
    farmName: 'Farm',
    reservedOrderIds: [],
    createdAt: new Date('2026-01-01'),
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
    bFindById: BatchModel.findById,
    bFindOneAndUpdate: BatchModel.findOneAndUpdate,
    bFindOne: BatchModel.findOne,
    bExists: BatchModel.exists,
    pUpdateOne: PaymentModel.updateOne,
    pFindOne: PaymentModel.findOne,
    pCreate: PaymentModel.create,
  };

  OrderModel.findOne = impl.oFindOne ?? originals.oFindOne;
  OrderModel.findById = impl.oFindById ?? originals.oFindById;
  OrderModel.updateOne = impl.oUpdateOne ?? originals.oUpdateOne;
  OrderModel.findOneAndUpdate = impl.oFindOneAndUpdate ?? originals.oFindOneAndUpdate;
  OrderModel.updateMany = impl.oUpdateMany ?? originals.oUpdateMany;
  BatchModel.findById = impl.bFindById ?? originals.bFindById;
  BatchModel.findOneAndUpdate = impl.bFindOneAndUpdate ?? originals.bFindOneAndUpdate;
  BatchModel.findOne = impl.bFindOne ?? originals.bFindOne;
  BatchModel.exists = impl.bExists ?? originals.bExists;
  PaymentModel.updateOne = impl.pUpdateOne ?? originals.pUpdateOne;
  PaymentModel.findOne = impl.pFindOne ?? originals.pFindOne;
  PaymentModel.create = impl.pCreate ?? originals.pCreate;

  return () => {
    OrderModel.findOne = originals.oFindOne;
    OrderModel.findById = originals.oFindById;
    OrderModel.updateOne = originals.oUpdateOne;
    OrderModel.findOneAndUpdate = originals.oFindOneAndUpdate;
    OrderModel.updateMany = originals.oUpdateMany;
    BatchModel.findById = originals.bFindById;
    BatchModel.findOneAndUpdate = originals.bFindOneAndUpdate;
    BatchModel.findOne = originals.bFindOne;
    BatchModel.exists = originals.bExists;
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

function singleValidationFetch(calls) {
  return mockFetch(async () => {
    calls.fetch += 1;
    if (calls.fetch > 1) {
      throw new Error('validation must not be called twice for one request');
    }
    return jsonResponse(makeValidValidation({ risk_level: '1' }));
  });
}

// ---------------------------------------------------------------------------
// F3: at most one gateway validation per callback/IPN request.
// ---------------------------------------------------------------------------

test('F3: success callback validates exactly once', async () => {
  const calls = { fetch: 0 };
  const restoreModels = mockModels({
    oFindOne: async () => makeOrder(),
    oUpdateOne: async () => ({ modifiedCount: 1 }),
    oFindOneAndUpdate: async () => null,
    bFindOneAndUpdate: async () => null,
    bFindOne: () => ({ select: async () => null }),
    pUpdateOne: async () => ({}),
    pFindOne: async () => null,
    pCreate: async () => ({}),
  });
  const restoreFetch = singleValidationFetch(calls);
  try {
    const result = await handlePaymentSuccess({ tran_id: 'KH_TEST_1', val_id: 'VAL_1' });
    assert.match(result.redirectUrl, /\/payment\/pending\?tranId=KH_TEST_1$/);
    assert.equal(calls.fetch, 1);
  } finally {
    restoreFetch();
    restoreModels();
  }
});

test('F3: fail callback validates at most once', async () => {
  const calls = { fetch: 0 };
  const restoreModels = mockModels({
    oFindOne: async () => makeOrder(),
    oUpdateOne: async () => ({ modifiedCount: 1 }),
    oFindOneAndUpdate: async () => null,
    bFindOneAndUpdate: async () => null,
    bFindOne: () => ({ select: async () => null }),
    pUpdateOne: async () => ({}),
    pFindOne: async () => null,
    pCreate: async () => ({}),
  });
  const restoreFetch = singleValidationFetch(calls);
  try {
    const result = await handlePaymentFail({ tran_id: 'KH_TEST_1', val_id: 'VAL_1' });
    assert.match(result.redirectUrl, /\/payment\/pending\?tranId=KH_TEST_1$/);
    assert.equal(calls.fetch, 1);
  } finally {
    restoreFetch();
    restoreModels();
  }
});

test('F3: cancel callback validates at most once', async () => {
  const calls = { fetch: 0 };
  const restoreModels = mockModels({
    oFindOne: async () => makeOrder(),
    oUpdateOne: async () => ({ modifiedCount: 1 }),
    oFindOneAndUpdate: async () => null,
    bFindOneAndUpdate: async () => null,
    bFindOne: () => ({ select: async () => null }),
    pUpdateOne: async () => ({}),
    pFindOne: async () => null,
    pCreate: async () => ({}),
  });
  const restoreFetch = singleValidationFetch(calls);
  try {
    const result = await handlePaymentCancel({ tran_id: 'KH_TEST_1', val_id: 'VAL_1' });
    assert.match(result.redirectUrl, /\/payment\/pending\?tranId=KH_TEST_1$/);
    assert.equal(calls.fetch, 1);
  } finally {
    restoreFetch();
    restoreModels();
  }
});

test('F3: IPN validates at most once', async () => {
  const calls = { fetch: 0 };
  const restoreModels = mockModels({
    oFindOne: async () => makeOrder(),
    oUpdateOne: async () => ({ modifiedCount: 1 }),
    oFindOneAndUpdate: async () => null,
    bFindOneAndUpdate: async () => null,
    bFindOne: () => ({ select: async () => null }),
    pUpdateOne: async () => ({}),
    pFindOne: async () => null,
    pCreate: async () => ({}),
  });
  const restoreFetch = singleValidationFetch(calls);
  try {
    const result = await handlePaymentIpn({ tran_id: 'KH_TEST_1', val_id: 'VAL_1' });
    assert.equal(result.ok, true);
    assert.equal(calls.fetch, 1);
  } finally {
    restoreFetch();
    restoreModels();
  }
});

test('F3: IPN with missing fields performs zero validations', async () => {
  let fetchCalls = 0;
  const restoreFetch = mockFetch(async () => { fetchCalls += 1; throw new Error('must not fetch'); });
  try {
    const result = await handlePaymentIpn({});
    assert.equal(result.ok, false);
    assert.equal(fetchCalls, 0);
  } finally {
    restoreFetch();
  }
});

// ---------------------------------------------------------------------------
// F5: duplicate delivery and concurrency.
// ---------------------------------------------------------------------------

test('F5: first negative IPN creates one record; duplicate adds none', async () => {
  const order = makeOrder({ status: 'failed', paymentStatus: 'unpaid' });
  const records = [];
  let creates = 0;
  const restoreModels = mockModels({
    oFindOne: async () => order,
    oUpdateOne: async () => ({ modifiedCount: 1 }),
    pFindOne: async (filter) =>
      records.find((record) => String(record.orderId) === String(filter.orderId) && record.status === filter.status) ?? null,
    pCreate: async (doc) => {
      creates += 1;
      records.push(doc);
      return doc;
    },
  });
  const restoreFetch = mockFetch(async () => jsonResponse({ status: 'FAILED', tran_id: 'KH_TEST_1', val_id: 'VAL_1' }));
  try {
    const first = await handlePaymentIpn({ tran_id: 'KH_TEST_1', val_id: 'VAL_1' });
    assert.equal(first.ok, true);
    assert.equal(creates, 1);
    assert.equal(records.length, 1);

    const second = await handlePaymentIpn({ tran_id: 'KH_TEST_1', val_id: 'VAL_1' });
    assert.equal(second.ok, true);
    assert.equal(creates, 1);
    assert.equal(records.length, 1);
  } finally {
    restoreFetch();
    restoreModels();
  }
});

test('F5: duplicate VALID success callback is a no-op after finalization', async () => {
  const calls = { fetch: 0, decrements: 0, upserts: 0 };
  const restoreModels = mockModels({
    oFindOne: async () => makeOrder({ status: 'confirmed', paymentStatus: 'paid', stockReservationState: 'reserved' }),
    bFindOneAndUpdate: async () => { calls.decrements += 1; return null; },
    bFindOne: () => ({ select: async () => null }),
    pUpdateOne: async () => { calls.upserts += 1; return {}; },
    oUpdateOne: async () => ({ modifiedCount: 1 }),
  });
  const restoreFetch = mockFetch(async () => { calls.fetch += 1; return jsonResponse(makeValidValidation()); });
  try {
    const result = await handlePaymentSuccess({ tran_id: 'KH_TEST_1', val_id: 'VAL_1' });
    assert.match(result.redirectUrl, /\/payment\/success\?tranId=KH_TEST_1$/);
    assert.deepEqual(calls, { fetch: 0, decrements: 0, upserts: 0 });
  } finally {
    restoreFetch();
    restoreModels();
  }
});

test('F5: success callback racing IPN decrements stock exactly once', async () => {
  const state = { status: 'pending', paymentStatus: 'unpaid', stockReservationState: undefined };
  const current = () => makeOrder({ ...state });
  let decrements = 0;
  const restoreModels = mockModels({
    oFindOne: async () => current(),
    oFindById: async () => current(),
    oFindOneAndUpdate: async () => {
      if (state.paymentStatus !== 'unpaid' || !['pending', 'failed'].includes(state.status)) return null;
      state.status = 'confirmed';
      state.paymentStatus = 'paid';
      state.stockReservationState = 'pending';
      return current();
    },
    oUpdateOne: async (_filter, update) => {
      Object.assign(state, update.$set ?? {});
      return { modifiedCount: 1 };
    },
    bFindOneAndUpdate: async () => {
      if (decrements > 0) return null;
      decrements += 1;
      return { _id: BATCH_ID };
    },
    bFindOne: () => ({ select: async () => (decrements > 0 ? { _id: BATCH_ID } : null) }),
    pUpdateOne: async () => ({}),
    pFindOne: async () => null,
    pCreate: async () => ({}),
  });
  const restoreFetch = mockFetch(async () => jsonResponse(makeValidValidation()));
  try {
    await Promise.all([
      handlePaymentSuccess({ tran_id: 'KH_TEST_1', val_id: 'VAL_1' }),
      handlePaymentIpn({ tran_id: 'KH_TEST_1', val_id: 'VAL_1' }),
    ]);
    assert.equal(decrements, 1);
    assert.equal(state.paymentStatus, 'paid');
    assert.equal(state.stockReservationState, 'reserved');
  } finally {
    restoreFetch();
    restoreModels();
  }
});

test('F5: concurrent reservation recovery decrements stock exactly once', async () => {
  const state = { status: 'confirmed', paymentStatus: 'paid', stockReservationState: 'pending' };
  const current = () => makeOrder({ ...state });
  let decrements = 0;
  const restoreModels = mockModels({
    oFindById: async () => current(),
    oUpdateOne: async (_filter, update) => {
      Object.assign(state, update.$set ?? {});
      return { modifiedCount: 1 };
    },
    bFindOneAndUpdate: async () => {
      if (decrements > 0) return null;
      decrements += 1;
      return { _id: BATCH_ID };
    },
    bFindOne: () => ({ select: async () => (decrements > 0 ? { _id: BATCH_ID } : null) }),
  });
  try {
    await Promise.all([finalizeValidPayment(current()), finalizeValidPayment(current())]);
    assert.equal(decrements, 1);
    assert.equal(state.stockReservationState, 'reserved');
  } finally {
    restoreModels();
  }
});

test('F5: refund path re-checks the batch and never blindly writes released', async () => {
  const order = makeOrder({ status: 'confirmed', paymentStatus: 'paid', stockReservationState: 'pending' });
  let batchChecks = 0;
  let orderUpdates = 0;
  const markerWrites = [];
  const restoreModels = mockModels({
    oFindById: async () => order,
    oUpdateOne: async (_filter, update) => {
      orderUpdates += 1;
      if (orderUpdates === 1) return { modifiedCount: 0 }; // refund update lost the race
      markerWrites.push(update.$set?.stockReservationState);
      return { modifiedCount: 1 };
    },
    bFindOneAndUpdate: async () => null,
    bFindOne: () => ({
      select: async () => {
        batchChecks += 1;
        return batchChecks >= 2 ? { _id: BATCH_ID } : null;
      },
    }),
  });
  try {
    await finalizeValidPayment(order);
    assert.deepEqual(markerWrites, ['reserved']);
  } finally {
    restoreModels();
  }
});

// ---------------------------------------------------------------------------
// H-3: late payment after batch dispatch/delivery.
// ---------------------------------------------------------------------------

function latePaymentHarness(batchStatus) {
  const state = { status: 'confirmed', paymentStatus: 'paid', stockReservationState: 'pending' };
  const calls = { decrements: 0 };
  const current = () => makeOrder({ ...state });
  const restoreModels = mockModels({
    oFindById: async () => current(),
    oUpdateOne: async (_filter, update) => {
      Object.assign(state, update.$set ?? {});
      return { modifiedCount: 1 };
    },
    bFindOneAndUpdate: async () => {
      calls.decrements += 1;
      return { _id: BATCH_ID, status: batchStatus };
    },
    bFindOne: () => ({ select: async () => null }),
  });
  return { state, calls, current, restore: restoreModels };
}

test('H-3: payment after dispatch advances the order to dispatched', async () => {
  const harness = latePaymentHarness('dispatched');
  try {
    const result = await finalizeValidPayment(harness.current());
    assert.match(result.redirectUrl, /\/payment\/success/);
    assert.equal(harness.calls.decrements, 1);
    assert.equal(harness.state.status, 'dispatched');
    assert.equal(harness.state.paymentStatus, 'paid');
    assert.equal(harness.state.stockReservationState, 'reserved');
  } finally {
    harness.restore();
  }
});

test('H-3: payment after delivery never leaves a new confirmed order', async () => {
  const harness = latePaymentHarness('delivered');
  try {
    const result = await finalizeValidPayment(harness.current());
    assert.match(result.redirectUrl, /\/payment\/success/);
    assert.equal(harness.calls.decrements, 1);
    assert.equal(harness.state.status, 'delivered');
    assert.equal(harness.state.paymentStatus, 'paid');
    assert.equal(harness.state.stockReservationState, 'reserved');
  } finally {
    harness.restore();
  }
});

test('H-3: duplicate callback after late delivery is a no-op', async () => {
  const harness = latePaymentHarness('delivered');
  try {
    await finalizeValidPayment(harness.current());
    const afterFirst = { ...harness.state };
    await finalizeValidPayment(harness.current());
    assert.equal(harness.calls.decrements, 1);
    assert.deepEqual({ ...harness.state }, afterFirst);
    assert.equal(harness.state.status, 'delivered');
  } finally {
    harness.restore();
  }
});

test('H-3: normal open-batch payment keeps the order confirmed', async () => {
  const harness = latePaymentHarness('open');
  try {
    await finalizeValidPayment(harness.current());
    assert.equal(harness.calls.decrements, 1);
    assert.equal(harness.state.status, 'confirmed');
    assert.equal(harness.state.paymentStatus, 'paid');
    assert.equal(harness.state.stockReservationState, 'reserved');
  } finally {
    harness.restore();
  }
});

test('H-3: insufficient stock on a delivered batch takes the refund path, not delivered', async () => {
  const state = { status: 'confirmed', paymentStatus: 'paid', stockReservationState: 'pending' };
  const current = () => makeOrder({ ...state });
  const restoreModels = mockModels({
    oFindById: async () => current(),
    oUpdateOne: async (_filter, update) => {
      Object.assign(state, update.$set ?? {});
      return { modifiedCount: 1 };
    },
    bFindOneAndUpdate: async () => null,
    bFindOne: () => ({ select: async () => null }),
  });
  try {
    await finalizeValidPayment(current());
    assert.equal(state.status, 'cancelled');
    assert.equal(state.paymentStatus, 'refund_pending');
    assert.equal(state.stockReservationState, 'released');
  } finally {
    restoreModels();
  }
});

// ---------------------------------------------------------------------------
// F5-B: batch cancellation retry.
// ---------------------------------------------------------------------------

function batchQuery(batch, reservedOrderIds) {
  return {
    select: () => ({ lean: async () => ({ reservedOrderIds }) }),
    then: (resolve, reject) => Promise.resolve(batch).then(resolve, reject),
    catch: (reject) => Promise.resolve(batch).catch(reject),
  };
}

test('F5: batch cancellation retry reconciles orders when batch is already cancelled', async () => {
  const batch = makeBatchDoc({ status: 'cancelled' });
  const updates = [];
  const restoreModels = mockModels({
    bFindById: () => batchQuery(batch, [ORDER_ID]),
    oUpdateMany: async (filter, update) => { updates.push({ filter, update }); return { modifiedCount: 1 }; },
  });
  try {
    const result = await changeOperatorBatchStatus(AUTH_OPERATOR, BATCH_ID_HEX, { status: 'cancelled' });
    assert.equal(result.status, 'cancelled');
    assert.equal(updates.length, 5);
    assert.equal(updates[1].update.$set.stockReservationState, 'reserved');
    assert.equal(updates[2].update.$set.stockReservationState, 'released');
  } finally {
    restoreModels();
  }
});

test('F5: batch cancellation retry after a partial failure is idempotent', async () => {
  const batch = makeBatchDoc({ status: 'cancelled' });
  let attempts = 0;
  const restoreModels = mockModels({
    bFindById: () => batchQuery(batch, []),
    oUpdateMany: async () => {
      attempts += 1;
      if (attempts === 1) throw new Error('simulated partial failure');
      return { modifiedCount: 1 };
    },
  });
  try {
    await assert.rejects(
      () => changeOperatorBatchStatus(AUTH_OPERATOR, BATCH_ID_HEX, { status: 'cancelled' }),
      /simulated partial failure/,
    );
    const result = await changeOperatorBatchStatus(AUTH_OPERATOR, BATCH_ID_HEX, { status: 'cancelled' });
    assert.equal(result.status, 'cancelled');
    assert.equal(attempts, 6); // 1 failed attempt + 5 successful reconciliation updates
  } finally {
    restoreModels();
  }
});

test('F5-C: operator stock edit uses a status CAS and reports a conflict', async () => {
  const batch = makeBatchDoc({ status: 'open' });
  let casFilter = null;
  let reads = 0;
  const restoreModels = mockModels({
    bFindById: async () => {
      reads += 1;
      return reads === 1 ? batch : { ...batch, status: 'cancelled' };
    },
    bFindOneAndUpdate: async (filter) => { casFilter = filter; return null; },
  });
  try {
    await assert.rejects(
      () => updateOperatorBatch(AUTH_OPERATOR, BATCH_ID_HEX, { title: 'New title' }),
      /no longer open for editing/,
    );
    assert.equal(String(casFilter?._id), BATCH_ID_HEX);
    assert.equal(casFilter?.status, 'open');
  } finally {
    restoreModels();
  }
});

test('F5-C: stock edit derives availableKg from the batch decrement, not order statuses', async () => {
  const batch = makeBatchDoc({ status: 'open', totalKg: 100, availableKg: 40, minOrderKg: 1 });
  const originalDb = mongoose.connection.db;
  mongoose.connection.db = {
    collection: () => ({
      find: () => ({ project: () => ({ toArray: async () => [{ quantityKg: 10 }] }) }),
    }),
  };
  let casFilter = null;
  let casUpdate = null;
  const restoreModels = mockModels({
    bFindById: async () => batch,
    bFindOneAndUpdate: async (filter, update) => {
      casFilter = filter;
      casUpdate = update;
      return { ...batch, ...update.$set };
    },
  });
  try {
    const result = await updateOperatorBatch(AUTH_OPERATOR, BATCH_ID_HEX, { totalKg: 120 });
    assert.equal(String(casFilter?._id), BATCH_ID_HEX);
    assert.equal(casFilter?.availableKg, 40);
    assert.equal(casUpdate?.$set?.availableKg, 60); // 120 - (100 - 40)
    assert.equal(result.totalKg, 120);
  } finally {
    restoreModels();
    mongoose.connection.db = originalDb;
  }
});

test('F5-C: stock edit fails safely when a reservation changes availableKg concurrently', async () => {
  const batch = makeBatchDoc({ status: 'open', totalKg: 100, availableKg: 40, minOrderKg: 1 });
  let liveAvailableKg = 40;
  const originalDb = mongoose.connection.db;
  mongoose.connection.db = {
    collection: () => ({
      find: () => ({
        project: () => ({
          toArray: async () => {
            // Simulate a concurrent reservation committing during getSoldKg.
            liveAvailableKg = 0;
            return [{ quantityKg: 10 }];
          },
        }),
      }),
    }),
  };
  const restoreModels = mockModels({
    bFindById: async () => ({ ...batch, availableKg: liveAvailableKg }),
    bFindOneAndUpdate: async (filter, update) => {
      if (filter.availableKg !== liveAvailableKg) return null; // CAS semantics
      liveAvailableKg = update.$set.availableKg;
      return { ...batch, ...update.$set };
    },
    bExists: async () => ({ _id: BATCH_ID }),
  });
  try {
    await assert.rejects(
      () => updateOperatorBatch(AUTH_OPERATOR, BATCH_ID_HEX, { totalKg: 120 }),
      /stock changed concurrently/,
    );
    assert.equal(liveAvailableKg, 0); // concurrent decrement was never clobbered
  } finally {
    restoreModels();
    mongoose.connection.db = originalDb;
  }
});

test('F5: cancel helper is idempotent when modeled against order state', async () => {
  const orders = [
    { _id: new mongoose.Types.ObjectId('65f100000000000000000011'), status: 'confirmed', paymentStatus: 'paid', stockReservationState: 'pending' },
    { _id: new mongoose.Types.ObjectId('65f100000000000000000012'), status: 'confirmed', paymentStatus: 'paid', stockReservationState: 'pending' },
    { _id: new mongoose.Types.ObjectId('65f100000000000000000013'), status: 'confirmed', paymentStatus: 'paid', stockReservationState: 'reserved' },
    { _id: new mongoose.Types.ObjectId('65f100000000000000000014'), status: 'confirmed', paymentStatus: 'unpaid', stockReservationState: undefined },
    { _id: new mongoose.Types.ObjectId('65f100000000000000000015'), status: 'confirmed', paymentStatus: 'refunded', stockReservationState: 'released' },
  ];
  const reservedIds = [orders[0]._id];
  const batch = { availableKg: 10, reservedOrderIds: reservedIds };

  function matches(order, filter) {
    if (filter.batchId !== undefined && String(filter.batchId) !== String(BATCH_ID)) return false;
    if (filter.status !== undefined && order.status !== filter.status) return false;
    if (filter.stockReservationState !== undefined && order.stockReservationState !== filter.stockReservationState) return false;
    if (filter.paymentStatus !== undefined) {
      const paymentFilter = filter.paymentStatus;
      if (typeof paymentFilter === 'string') {
        if (order.paymentStatus !== paymentFilter) return false;
      } else if (paymentFilter.$in && !paymentFilter.$in.includes(order.paymentStatus)) {
        return false;
      }
    }
    if (filter._id) {
      if (filter._id.$in && !filter._id.$in.some((id) => String(id) === String(order._id))) return false;
      if (filter._id.$nin && filter._id.$nin.some((id) => String(id) === String(order._id))) return false;
    }
    return true;
  }

  const restoreModels = mockModels({
    oUpdateMany: async (filter, update) => {
      let modified = 0;
      for (const order of orders) {
        if (!matches(order, filter)) continue;
        Object.assign(order, update.$set ?? {});
        modified += 1;
      }
      return { modifiedCount: modified };
    },
  });
  try {
    await cancelOrdersForCancelledBatch(BATCH_ID, reservedIds);
    const afterFirst = orders.map((order) => ({ ...order }));
    assert.equal(afterFirst[0].stockReservationState, 'reserved');
    assert.equal(afterFirst[1].stockReservationState, 'released');
    assert.equal(afterFirst[2].stockReservationState, 'reserved');
    assert.equal(afterFirst[0].paymentStatus, 'refund_pending');
    assert.equal(afterFirst[1].paymentStatus, 'refund_pending');
    assert.equal(afterFirst[2].paymentStatus, 'refund_pending');
    assert.equal(afterFirst[3].status, 'cancelled');
    assert.equal(afterFirst[3].paymentStatus, 'unpaid');
    assert.equal(afterFirst[4].status, 'cancelled');
    assert.equal(afterFirst[4].paymentStatus, 'refunded');
    assert.equal(batch.availableKg, 10); // this path never restores or decrements stock
    assert.deepEqual(batch.reservedOrderIds, reservedIds); // reservation markers untouched

    await cancelOrdersForCancelledBatch(BATCH_ID, reservedIds);
    assert.deepEqual(orders.map((order) => ({ ...order })), afterFirst); // second run is a no-op
  } finally {
    restoreModels();
  }
});
