import test, { afterEach, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';

import { env } from '../dist/config/env.js';
import { OrderModel } from '../dist/modules/order/order.model.js';
import { BatchModel } from '../dist/modules/batch/batch.model.js';
import { PaymentModel } from '../dist/modules/payment/payment.model.js';
import {
  handlePaymentCancel,
  handlePaymentFail,
  handlePaymentIpn,
  handlePaymentSuccess,
} from '../dist/modules/payment/payment.service.js';

const ORDER_ID = new mongoose.Types.ObjectId('65f100000000000000000001');
const BATCH_ID = new mongoose.Types.ObjectId('65f100000000000000000002');

const VICTIM_TRAN_ID = 'KH_VICTIM_TRAN';
const ATTACKER_TRAN_ID = 'KH_ATTACKER_TRAN';
const ATTACKER_VAL_ID = 'ATTACKER_VAL_ID';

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

function victimOrder(overrides = {}) {
  return {
    _id: ORDER_ID,
    batchId: BATCH_ID,
    tranId: VICTIM_TRAN_ID,
    quantityKg: 5,
    totalAmount: 500,
    buyerEmail: 'victim@example.com',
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

function attackerValidation(overrides = {}) {
  return {
    status: 'VALID',
    tran_id: ATTACKER_TRAN_ID,
    val_id: ATTACKER_VAL_ID,
    amount: '500.00',
    currency: 'BDT',
    currency_type: 'BDT',
    currency_amount: '500.00',
    card_type: 'VISA',
    risk_level: '0',
    ...overrides,
  };
}

function zeroCalls() {
  return { orderUpdate: 0, claim: 0, decrement: 0, paymentUpsert: 0, paymentCreate: 0 };
}

function securityMocks(calls, order) {
  return {
    oFindOne: async () => order,
    oFindById: async () => order,
    oUpdateOne: async () => { calls.orderUpdate += 1; return { modifiedCount: 1 }; },
    oFindOneAndUpdate: async () => { calls.claim += 1; return null; },
    bFindOneAndUpdate: async () => { calls.decrement += 1; return null; },
    bFindOne: () => ({ select: async () => null }),
    pUpdateOne: async () => { calls.paymentUpsert += 1; return {}; },
    pFindOne: async () => null,
    pCreate: async () => { calls.paymentCreate += 1; return {}; },
  };
}

// ---------------------------------------------------------------------------
// Reproduction: validation results for a DIFFERENT transaction must never be
// applied to the order identified by the payload's tran_id.
// ---------------------------------------------------------------------------

test('success callback: VALID validation for a different transaction must not mutate the victim order', async () => {
  const calls = zeroCalls();
  const restoreModels = mockModels(securityMocks(calls, victimOrder()));
  const restoreFetch = mockFetch(async () => jsonResponse(attackerValidation({ status: 'VALID' })));
  try {
    const result = await handlePaymentSuccess({ tran_id: VICTIM_TRAN_ID, val_id: ATTACKER_VAL_ID });
    assert.doesNotMatch(result.redirectUrl, /\/payment\/success/);
    assert.deepEqual(calls, zeroCalls());
  } finally {
    restoreFetch();
    restoreModels();
  }
});

test('fail callback: negative validation for a different transaction must not mutate the victim order', async () => {
  const calls = zeroCalls();
  const restoreModels = mockModels(securityMocks(calls, victimOrder()));
  const restoreFetch = mockFetch(async () => jsonResponse(attackerValidation({ status: 'FAILED' })));
  try {
    const result = await handlePaymentFail({ tran_id: VICTIM_TRAN_ID, val_id: ATTACKER_VAL_ID });
    assert.doesNotMatch(result.redirectUrl, /\/payment\/fail/);
    assert.deepEqual(calls, zeroCalls());
  } finally {
    restoreFetch();
    restoreModels();
  }
});

test('cancel callback: negative validation for a different transaction must not mutate the victim order', async () => {
  const calls = zeroCalls();
  const restoreModels = mockModels(securityMocks(calls, victimOrder()));
  const restoreFetch = mockFetch(async () => jsonResponse(attackerValidation({ status: 'CANCELLED' })));
  try {
    const result = await handlePaymentCancel({ tran_id: VICTIM_TRAN_ID, val_id: ATTACKER_VAL_ID });
    assert.doesNotMatch(result.redirectUrl, /\/payment\/cancel/);
    assert.deepEqual(calls, zeroCalls());
  } finally {
    restoreFetch();
    restoreModels();
  }
});

test('IPN: negative validation for a different transaction must not mutate the victim order', async () => {
  const calls = zeroCalls();
  const restoreModels = mockModels(securityMocks(calls, victimOrder()));
  const restoreFetch = mockFetch(async () => jsonResponse(attackerValidation({ status: 'FAILED' })));
  try {
    await handlePaymentIpn({ tran_id: VICTIM_TRAN_ID, val_id: ATTACKER_VAL_ID });
    assert.deepEqual(calls, zeroCalls());
  } finally {
    restoreFetch();
    restoreModels();
  }
});

test('IPN: VALID validation for a different transaction must not finalize the victim order', async () => {
  const calls = zeroCalls();
  const restoreModels = mockModels(securityMocks(calls, victimOrder()));
  const restoreFetch = mockFetch(async () => jsonResponse(attackerValidation({ status: 'VALID' })));
  try {
    await handlePaymentIpn({ tran_id: VICTIM_TRAN_ID, val_id: ATTACKER_VAL_ID });
    assert.deepEqual(calls, zeroCalls());
  } finally {
    restoreFetch();
    restoreModels();
  }
});

test('success callback: negative validation for a different transaction must not mutate the victim order', async () => {
  const calls = zeroCalls();
  const restoreModels = mockModels(securityMocks(calls, victimOrder()));
  const restoreFetch = mockFetch(async () => jsonResponse(attackerValidation({ status: 'FAILED' })));
  try {
    const result = await handlePaymentSuccess({ tran_id: VICTIM_TRAN_ID, val_id: ATTACKER_VAL_ID });
    assert.doesNotMatch(result.redirectUrl, /\/payment\/success/);
    assert.deepEqual(calls, zeroCalls());
  } finally {
    restoreFetch();
    restoreModels();
  }
});

test('fail callback: validation response for a different val_id must not mutate the order', async () => {
  const calls = zeroCalls();
  const restoreModels = mockModels(securityMocks(calls, victimOrder()));
  const restoreFetch = mockFetch(async () => jsonResponse({
    status: 'FAILED',
    tran_id: VICTIM_TRAN_ID,
    val_id: 'SOME_OTHER_VAL_ID',
  }));
  try {
    const result = await handlePaymentFail({ tran_id: VICTIM_TRAN_ID, val_id: ATTACKER_VAL_ID });
    assert.doesNotMatch(result.redirectUrl, /\/payment\/fail/);
    assert.deepEqual(calls, zeroCalls());
  } finally {
    restoreFetch();
    restoreModels();
  }
});

// ---------------------------------------------------------------------------
// Recovery authorization: an unauthenticated callback may only drive F1
// recovery when it is bound to the order (value_a or gateway validation).
// ---------------------------------------------------------------------------

test('recovery authorization: victim tran_id without value_a cannot trigger recovery', async () => {
  const state = { status: 'confirmed', paymentStatus: 'paid', stockReservationState: 'pending' };
  const calls = zeroCalls();
  let decrements = 0;
  const restoreModels = mockModels({
    oFindOne: async () => victimOrder({ ...state }),
    oFindById: async () => victimOrder({ ...state }),
    oUpdateOne: async () => { calls.orderUpdate += 1; return { modifiedCount: 1 }; },
    oFindOneAndUpdate: async () => { calls.claim += 1; return null; },
    bFindOneAndUpdate: async () => { decrements += 1; return { _id: BATCH_ID }; },
    bFindOne: () => ({ select: async () => null }),
    pUpdateOne: async () => { calls.paymentUpsert += 1; return {}; },
    pFindOne: async () => null,
    pCreate: async () => { calls.paymentCreate += 1; return {}; },
  });
  const restoreFetch = mockFetch(async () => jsonResponse(attackerValidation({ status: 'VALID' })));
  try {
    const result = await handlePaymentSuccess({ tran_id: VICTIM_TRAN_ID, val_id: ATTACKER_VAL_ID });
    assert.match(result.redirectUrl, /\/payment\/pending/);
    assert.equal(decrements, 0);
    assert.equal(state.stockReservationState, 'pending');
    assert.equal(calls.orderUpdate, 0);
  } finally {
    restoreFetch();
    restoreModels();
  }
});

test('recovery authorization: mismatched value_a cannot trigger recovery', async () => {
  const state = { status: 'confirmed', paymentStatus: 'paid', stockReservationState: 'pending' };
  let decrements = 0;
  const restoreModels = mockModels({
    oFindOne: async () => victimOrder({ ...state }),
    oFindById: async () => victimOrder({ ...state }),
    oUpdateOne: async () => ({ modifiedCount: 1 }),
    oFindOneAndUpdate: async () => null,
    bFindOneAndUpdate: async () => { decrements += 1; return { _id: BATCH_ID }; },
    bFindOne: () => ({ select: async () => null }),
    pUpdateOne: async () => ({}),
    pFindOne: async () => null,
    pCreate: async () => ({}),
  });
  const restoreFetch = mockFetch(async () => jsonResponse(attackerValidation({ status: 'VALID' })));
  try {
    await handlePaymentSuccess({
      tran_id: VICTIM_TRAN_ID,
      val_id: ATTACKER_VAL_ID,
      value_a: '65f100000000000000000099',
    });
    assert.equal(decrements, 0);
    assert.equal(state.stockReservationState, 'pending');
  } finally {
    restoreFetch();
    restoreModels();
  }
});

test('recovery authorization: gateway-bound validation can still recover without value_a', async () => {
  const state = { status: 'confirmed', paymentStatus: 'paid', stockReservationState: 'pending' };
  let decrements = 0;
  const restoreModels = mockModels({
    oFindOne: async () => victimOrder({ ...state }),
    oFindById: async () => victimOrder({ ...state }),
    oUpdateOne: async (_filter, update) => {
      Object.assign(state, update.$set ?? {});
      return { modifiedCount: 1 };
    },
    oFindOneAndUpdate: async () => null,
    bFindOneAndUpdate: async () => { decrements += 1; return { _id: BATCH_ID }; },
    bFindOne: () => ({ select: async () => null }),
    pUpdateOne: async () => ({}),
    pFindOne: async () => null,
    pCreate: async () => ({}),
  });
  const restoreFetch = mockFetch(async () => jsonResponse({
    status: 'VALID',
    tran_id: VICTIM_TRAN_ID,
    val_id: ATTACKER_VAL_ID,
    amount: '500.00',
    currency: 'BDT',
    currency_type: 'BDT',
    currency_amount: '500.00',
    risk_level: '0',
  }));
  try {
    const result = await handlePaymentSuccess({ tran_id: VICTIM_TRAN_ID, val_id: ATTACKER_VAL_ID });
    assert.match(result.redirectUrl, /\/payment\/success/);
    assert.equal(decrements, 1);
    assert.equal(state.stockReservationState, 'reserved');
  } finally {
    restoreFetch();
    restoreModels();
  }
});

test('recovery authorization: unbound negative fail callback cannot touch a paid pending order', async () => {
  const calls = zeroCalls();
  const restoreModels = mockModels({
    oFindOne: async () => victimOrder({ status: 'confirmed', paymentStatus: 'paid', stockReservationState: 'pending' }),
    oUpdateOne: async () => { calls.orderUpdate += 1; return { modifiedCount: 1 }; },
    pFindOne: async () => null,
    pCreate: async () => { calls.paymentCreate += 1; return {}; },
  });
  const restoreFetch = mockFetch(async () => jsonResponse(attackerValidation({ status: 'FAILED' })));
  try {
    const result = await handlePaymentFail({ tran_id: VICTIM_TRAN_ID, val_id: ATTACKER_VAL_ID });
    assert.match(result.redirectUrl, /\/payment\/pending/);
    assert.equal(calls.orderUpdate, 0);
    assert.equal(calls.paymentCreate, 0);
  } finally {
    restoreFetch();
    restoreModels();
  }
});

test('recovery authorization: terminal refund order marker is still reconciled without value_a', async () => {
  const state = { status: 'cancelled', paymentStatus: 'refund_pending', stockReservationState: 'pending' };
  let decrements = 0;
  const restoreModels = mockModels({
    oFindOne: async () => victimOrder({ ...state }),
    oFindById: async () => victimOrder({ ...state }),
    oUpdateOne: async (_filter, update) => {
      Object.assign(state, update.$set ?? {});
      return { modifiedCount: 1 };
    },
    oFindOneAndUpdate: async () => null,
    bFindOneAndUpdate: async () => { decrements += 1; return null; },
    bFindOne: () => ({ select: async () => null }),
    pUpdateOne: async () => ({}),
    pFindOne: async () => null,
    pCreate: async () => ({}),
  });
  const restoreFetch = mockFetch(async () => { throw new Error('gateway must not be called'); });
  try {
    const result = await handlePaymentSuccess({ tran_id: VICTIM_TRAN_ID, val_id: ATTACKER_VAL_ID });
    assert.match(result.redirectUrl, /\/payment\/success/);
    assert.equal(decrements, 0);
    assert.equal(state.stockReservationState, 'released');
  } finally {
    restoreFetch();
    restoreModels();
  }
});

test('success callback: amount mismatch on a bound validation marks the order failed', async () => {
  const calls = zeroCalls();
  const restoreModels = mockModels(securityMocks(calls, victimOrder()));
  const restoreFetch = mockFetch(async () => jsonResponse({
    status: 'VALID',
    tran_id: VICTIM_TRAN_ID,
    val_id: 'VAL_1',
    amount: '499.00',
    currency: 'BDT',
    currency_type: 'BDT',
    currency_amount: '499.00',
    risk_level: '0',
  }));
  try {
    const result = await handlePaymentSuccess({ tran_id: VICTIM_TRAN_ID, val_id: 'VAL_1' });
    assert.match(result.redirectUrl, /\/payment\/fail\?tranId=KH_VICTIM_TRAN$/);
    assert.equal(calls.orderUpdate, 1);
    assert.equal(calls.paymentCreate, 1);
  } finally {
    restoreFetch();
    restoreModels();
  }
});

test('success callback: non-BDT currency marks the order failed', async () => {
  const calls = zeroCalls();
  const restoreModels = mockModels(securityMocks(calls, victimOrder()));
  const restoreFetch = mockFetch(async () => jsonResponse({
    status: 'VALID',
    tran_id: VICTIM_TRAN_ID,
    val_id: 'VAL_1',
    amount: '500.00',
    currency: 'USD',
    currency_type: 'USD',
    currency_amount: '500.00',
    risk_level: '0',
  }));
  try {
    const result = await handlePaymentSuccess({ tran_id: VICTIM_TRAN_ID, val_id: 'VAL_1' });
    assert.match(result.redirectUrl, /\/payment\/fail\?tranId=KH_VICTIM_TRAN$/);
    assert.equal(calls.orderUpdate, 1);
    assert.equal(calls.paymentCreate, 1);
  } finally {
    restoreFetch();
    restoreModels();
  }
});

// ---------------------------------------------------------------------------
// Legitimate behavior must be preserved.
// ---------------------------------------------------------------------------

test('fail callback: legitimate negative validation still marks the matching order failed', async () => {
  let failedUpdate = null;
  let createdRecord = null;
  const order = victimOrder();
  const restoreModels = mockModels({
    oFindOne: async () => order,
    oUpdateOne: async (_filter, update) => { failedUpdate = update; return { modifiedCount: 1 }; },
    pFindOne: async () => null,
    pCreate: async (doc) => { createdRecord = doc; return {}; },
  });
  const restoreFetch = mockFetch(async () => jsonResponse({
    status: 'FAILED',
    tran_id: VICTIM_TRAN_ID,
    val_id: 'VICTIM_VAL_ID',
  }));
  try {
    const result = await handlePaymentFail({ tran_id: VICTIM_TRAN_ID, val_id: 'VICTIM_VAL_ID' });
    assert.match(result.redirectUrl, /\/payment\/fail\?tranId=KH_VICTIM_TRAN$/);
    assert.equal(failedUpdate?.$set?.status, 'failed');
    assert.equal(createdRecord?.status, 'FAILED');
  } finally {
    restoreFetch();
    restoreModels();
  }
});
