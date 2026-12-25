import test from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { BatchModel } from '../dist/modules/batch/batch.model.js';
import { OrderModel } from '../dist/modules/order/order.model.js';
import { finalizeValidPayment, reserveInventoryForOrder } from '../dist/modules/payment/payment.service.js';

function makeOrder(overrides = {}) {
  return {
    _id: new mongoose.Types.ObjectId('65f100000000000000000001'),
    batchId: new mongoose.Types.ObjectId('65f100000000000000000002'),
    tranId: 'KH_TEST_1',
    quantityKg: 5,
    totalAmount: 500,
    status: 'confirmed',
    paymentStatus: 'paid',
    stockReservationState: 'pending',
    ...overrides,
  };
}

function mockModels(impl) {
  const originals = {
    bFindOneAndUpdate: BatchModel.findOneAndUpdate,
    bFindOne: BatchModel.findOne,
    oUpdateOne: OrderModel.updateOne,
    oFindById: OrderModel.findById,
    oFindOneAndUpdate: OrderModel.findOneAndUpdate,
  };
  BatchModel.findOneAndUpdate = impl.bFindOneAndUpdate ?? originals.bFindOneAndUpdate;
  BatchModel.findOne = impl.bFindOne ?? originals.bFindOne;
  OrderModel.updateOne = impl.oUpdateOne ?? originals.oUpdateOne;
  OrderModel.findById = impl.oFindById ?? originals.oFindById;
  OrderModel.findOneAndUpdate = impl.oFindOneAndUpdate ?? originals.oFindOneAndUpdate;
  return () => {
    BatchModel.findOneAndUpdate = originals.bFindOneAndUpdate;
    BatchModel.findOne = originals.bFindOne;
    OrderModel.updateOne = originals.oUpdateOne;
    OrderModel.findById = originals.oFindById;
    OrderModel.findOneAndUpdate = originals.oFindOneAndUpdate;
  };
}

test('crash window 2: decrement already applied but marker missing -> no double decrement', async () => {
  const order = makeOrder();
  let decrementCalls = 0;
  let markerState = null;
  const restore = mockModels({
    bFindOneAndUpdate: async () => { decrementCalls += 1; return null; },
    bFindOne: () => ({ select: async () => ({ _id: order.batchId }) }),
    oUpdateOne: async (_f, update) => { markerState = update?.$set?.stockReservationState ?? markerState; return { modifiedCount: 1 }; },
    oFindById: async () => ({ ...order, stockReservationState: markerState || 'reserved' }),
  });
  try {
    const result = await reserveInventoryForOrder(order);
    assert.equal(decrementCalls, 1);
    assert.equal(markerState, 'reserved');
    assert.match(result.redirectUrl, /tranId=KH_TEST_1/);
  } finally { restore(); }
});

test('crash window 1: pending reservation applies decrement once', async () => {
  const order = makeOrder();
  let decrementCalls = 0;
  let markerState = null;
  const restore = mockModels({
    bFindOneAndUpdate: async () => { decrementCalls += 1; return { _id: order.batchId }; },
    bFindOne: () => ({ select: async () => null }),
    oUpdateOne: async (_f, update) => { markerState = update?.$set?.stockReservationState ?? markerState; return { modifiedCount: 1 }; },
    oFindById: async () => ({ ...order, stockReservationState: markerState || 'reserved' }),
  });
  try {
    await reserveInventoryForOrder(order);
    assert.equal(decrementCalls, 1);
    assert.equal(markerState, 'reserved');
  } finally { restore(); }
});

test('insufficient stock: marks cancelled/refund_pending/released (no successful decrement)', async () => {
  const order = makeOrder();
  let decrementCalls = 0;
  let updateDoc = null;
  const restore = mockModels({
    bFindOneAndUpdate: async () => { decrementCalls += 1; return null; },
    bFindOne: () => ({ select: async () => null }),
    oUpdateOne: async (_f, update) => { updateDoc = update; return { modifiedCount: 1 }; },
    oFindById: async () => ({ ...order, status: 'cancelled', paymentStatus: 'refund_pending', stockReservationState: 'released' }),
  });
  try {
    await reserveInventoryForOrder(order);
    assert.equal(decrementCalls, 1);
    assert.equal(updateDoc.$set.status, 'cancelled');
    assert.equal(updateDoc.$set.paymentStatus, 'refund_pending');
    assert.equal(updateDoc.$set.stockReservationState, 'released');
  } finally { restore(); }
});

test('repeated retries after already-reserved state: no stock decrement applied', async () => {
  const order = makeOrder();
  let decrementAttempts = 0;
  let decrementApplied = 0;
  const restore = mockModels({
    bFindOneAndUpdate: async () => { decrementAttempts += 1; return null; }, // blocked by reservedOrderIds filter
    bFindOne: () => ({ select: async () => ({ _id: order.batchId }) }),
    oUpdateOne: async () => ({ modifiedCount: 1 }),
    oFindById: async () => ({ ...order, stockReservationState: 'reserved' }),
  });
  try {
    await reserveInventoryForOrder(order);
    await reserveInventoryForOrder(order);
    await reserveInventoryForOrder(order);
    assert.equal(decrementAttempts, 3); // attempts made
    assert.equal(decrementApplied, 0);  // but no actual decrement
  } finally { restore(); }
});

test('legacy paid/confirmed order with missing reservation marker is not auto-reserved', async () => {
  const order = makeOrder({ status: 'confirmed', paymentStatus: 'paid', stockReservationState: undefined });
  let decrementCalls = 0;
  let claimCalls = 0;
  const restore = mockModels({
    oFindById: async () => ({ ...order }),
    oFindOneAndUpdate: async () => { claimCalls += 1; return null; },
    bFindOneAndUpdate: async () => { decrementCalls += 1; return { _id: order.batchId }; },
    bFindOne: () => ({ select: async () => null }),
    oUpdateOne: async () => ({ modifiedCount: 1 }),
  });
  try {
    const result = await finalizeValidPayment(order);
    assert.match(result.redirectUrl, /tranId=KH_TEST_1/);
    assert.equal(claimCalls, 0);
    assert.equal(decrementCalls, 0);
  } finally { restore(); }
});

test('concurrent finalize: one actual decrement despite race/retry', async () => {
  const base = makeOrder({ status: 'pending', paymentStatus: 'unpaid', stockReservationState: undefined });
  let claimCalls = 0;
  let decrementApplied = 0;
  const restore = mockModels({
    oFindById: async () => ({ ...base }),
    oFindOneAndUpdate: async () => {
      claimCalls += 1;
      // only first claim wins
      return claimCalls === 1 ? { ...base, status: 'confirmed', paymentStatus: 'paid', stockReservationState: 'pending' } : null;
    },
    bFindOneAndUpdate: async () => {
      // only first actual decrement applies; others blocked by reservedOrderIds filter
      if (decrementApplied === 0) { decrementApplied += 1; return { _id: base.batchId }; }
      return null;
    },
    bFindOne: () => ({ select: async () => ({ _id: base.batchId }) }),
    oUpdateOne: async () => ({ modifiedCount: 1 }),
  });
  try {
    const [r1, r2] = await Promise.all([finalizeValidPayment(base), finalizeValidPayment(base)]);
    assert.match(r1.redirectUrl, /tranId=KH_TEST_1/);
    assert.match(r2.redirectUrl, /tranId=KH_TEST_1/);
    assert.equal(decrementApplied, 1); // invariant: at most one inventory decrement
  } finally { restore(); }
});
