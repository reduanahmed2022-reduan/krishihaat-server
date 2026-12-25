import test from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';

import { OrderModel } from '../dist/modules/order/order.model.js';
import { BatchModel } from '../dist/modules/batch/batch.model.js';
import { PaymentModel } from '../dist/modules/payment/payment.model.js';
import { completeManualRefund, finalizeValidPayment } from '../dist/modules/payment/payment.service.js';
import { getRevenueSummary, orderCountsAsSold } from '../dist/modules/payment/payment.metrics.js';
import { cancelOrdersForCancelledBatch } from '../dist/modules/batch/batch.service.js';
import { verifyAdmin } from '../dist/middlewares/verifyAdmin.js';

const ORDER_ID = new mongoose.Types.ObjectId('65f100000000000000000001');
const BATCH_ID = new mongoose.Types.ObjectId('65f100000000000000000002');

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
    status: 'cancelled',
    paymentStatus: 'refund_pending',
    stockReservationState: 'reserved',
    ...overrides,
  };
}

function mockModels(impl = {}) {
  const originals = {
    oFindById: OrderModel.findById,
    oFindOneAndUpdate: OrderModel.findOneAndUpdate,
    oUpdateOne: OrderModel.updateOne,
    oUpdateMany: OrderModel.updateMany,
    oAggregate: OrderModel.aggregate,
    bFindOne: BatchModel.findOne,
    bUpdateOne: BatchModel.updateOne,
    bFindOneAndUpdate: BatchModel.findOneAndUpdate,
    pFindOne: PaymentModel.findOne,
    pAggregate: PaymentModel.aggregate,
  };
  OrderModel.findById = impl.oFindById ?? originals.oFindById;
  OrderModel.findOneAndUpdate = impl.oFindOneAndUpdate ?? originals.oFindOneAndUpdate;
  OrderModel.updateOne = impl.oUpdateOne ?? originals.oUpdateOne;
  OrderModel.updateMany = impl.oUpdateMany ?? originals.oUpdateMany;
  OrderModel.aggregate = impl.oAggregate ?? originals.oAggregate;
  BatchModel.findOne = impl.bFindOne ?? originals.bFindOne;
  BatchModel.updateOne = impl.bUpdateOne ?? originals.bUpdateOne;
  BatchModel.findOneAndUpdate = impl.bFindOneAndUpdate ?? originals.bFindOneAndUpdate;
  PaymentModel.findOne = impl.pFindOne ?? originals.pFindOne;
  PaymentModel.aggregate = impl.pAggregate ?? originals.pAggregate;

  return () => {
    OrderModel.findById = originals.oFindById;
    OrderModel.findOneAndUpdate = originals.oFindOneAndUpdate;
    OrderModel.updateOne = originals.oUpdateOne;
    OrderModel.updateMany = originals.oUpdateMany;
    OrderModel.aggregate = originals.oAggregate;
    BatchModel.findOne = originals.bFindOne;
    BatchModel.updateOne = originals.bUpdateOne;
    BatchModel.findOneAndUpdate = originals.bFindOneAndUpdate;
    PaymentModel.findOne = originals.pFindOne;
    PaymentModel.aggregate = originals.pAggregate;
  };
}

function refundHarness({ orderOverrides = {}, payment = { amount: 500 }, reserved = true, casError = null } = {}) {
  const state = {
    order: makeOrder(orderOverrides),
    reserved,
    stockIncrements: 0,
    batchUpdates: 0,
    refundPendingSeen: false,
  };
  const current = () => ({ ...state.order });

  const restore = mockModels({
    oFindById: async () => current(),
    oFindOneAndUpdate: async (filter, update) => {
      if (casError) throw casError;
      const order = state.order;
      if (filter.paymentStatus !== undefined && filter.paymentStatus !== order.paymentStatus) return null;
      if (filter.refund && filter.refund.$exists === false && order.refund) return null;
      if (filter['refund.status'] !== undefined && order.refund?.status !== filter['refund.status']) return null;
      if (filter['refund.reference'] !== undefined && order.refund?.reference !== filter['refund.reference']) return null;
      for (const [key, value] of Object.entries(update.$set ?? {})) {
        if (key.startsWith('refund.')) {
          order.refund = order.refund ?? {};
          order.refund[key.slice('refund.'.length)] = value;
        } else {
          order[key] = value;
        }
      }
      return current();
    },
    bFindOne: () => ({
      select: async () => (state.reserved ? { _id: BATCH_ID } : null),
    }),
    bUpdateOne: async (_filter, update) => {
      state.batchUpdates += 1;
      if (!state.reserved) return { modifiedCount: 0 };
      state.reserved = false;
      state.stockIncrements += update.$inc.availableKg;
      return { modifiedCount: 1 };
    },
    pFindOne: async () => payment,
  });

  return { state, current, restore };
}

// ---------------------------------------------------------------------------
// Refund completion
// ---------------------------------------------------------------------------

test('completes a full refund and restores eligible stock exactly once', async () => {
  const harness = refundHarness();
  try {
    const result = await completeManualRefund({
      orderId: String(ORDER_ID),
      amount: 500,
      reference: 'BANK-TX-1',
      actorId: 'admin_1',
    });

    assert.equal(result.paymentStatus, 'refunded');
    assert.equal(result.amount, 500);
    assert.equal(result.currency, 'BDT');
    assert.equal(result.reference, 'BANK-TX-1');
    assert.equal(result.completedBy, 'admin_1');
    assert.equal(result.stockDisposition, 'restored');
    assert.equal(result.stockRestoredKg, 5);
    assert.equal(harness.state.stockIncrements, 5);
    assert.equal(harness.state.order.paymentStatus, 'refunded');
    assert.equal(harness.state.order.stockReservationState, 'released');
    assert.equal(harness.state.order.refund.reference, 'BANK-TX-1');
    assert.equal(harness.state.order.refund.completedBy, 'admin_1');
    assert.equal(harness.state.order.refund.currency, 'BDT');
  } finally {
    harness.restore();
  }
});

test('rejects a partial (or otherwise mismatched) refund amount', async () => {
  const harness = refundHarness();
  try {
    await assert.rejects(
      () =>
        completeManualRefund({
          orderId: String(ORDER_ID),
          amount: 250,
          reference: 'BANK-TX-2',
          actorId: 'admin_1',
        }),
      (error) => error?.statusCode === 400,
    );
    assert.equal(harness.state.stockIncrements, 0);
    assert.equal(harness.state.order.paymentStatus, 'refund_pending');
  } finally {
    harness.restore();
  }
});

test('only admins may complete refunds', async () => {
  const run = (req) => new Promise((resolve) => verifyAdmin(req, {}, (error) => resolve(error ?? null)));

  assert.equal((await run({ authUser: { role: 'user' } }))?.statusCode, 403);
  assert.equal((await run({ authUser: { role: 'operator' } }))?.statusCode, 403);
  assert.equal(await run({ authUser: { role: 'admin' } }), null);
  assert.equal((await run({}))?.statusCode, 401);
});

test('rejects a duplicate refund completion', async () => {
  const harness = refundHarness({ orderOverrides: { paymentStatus: 'refunded' } });
  try {
    await assert.rejects(
      () =>
        completeManualRefund({
          orderId: String(ORDER_ID),
          amount: 500,
          reference: 'BANK-TX-3',
          actorId: 'admin_1',
        }),
      (error) => error?.statusCode === 409,
    );
    assert.equal(harness.state.stockIncrements, 0);
  } finally {
    harness.restore();
  }
});

test('rejects an order that is not refund pending', async () => {
  const harness = refundHarness({ orderOverrides: { paymentStatus: 'paid', status: 'confirmed' } });
  try {
    await assert.rejects(
      () =>
        completeManualRefund({
          orderId: String(ORDER_ID),
          amount: 500,
          reference: 'BANK-TX-4',
          actorId: 'admin_1',
        }),
      (error) => error?.statusCode === 409,
    );
  } finally {
    harness.restore();
  }
});

test('rejects an empty external reference', async () => {
  const harness = refundHarness();
  try {
    await assert.rejects(
      () =>
        completeManualRefund({
          orderId: String(ORDER_ID),
          amount: 500,
          reference: '   ',
          actorId: 'admin_1',
        }),
      (error) => error?.statusCode === 400,
    );
  } finally {
    harness.restore();
  }
});

test('maps a duplicate external reference to a conflict', async () => {
  const duplicate = Object.assign(new Error('duplicate key'), { code: 11000 });
  const harness = refundHarness({ casError: duplicate });
  try {
    await assert.rejects(
      () =>
        completeManualRefund({
          orderId: String(ORDER_ID),
          amount: 500,
          reference: 'BANK-TX-DUP',
          actorId: 'admin_1',
        }),
      (error) => error?.statusCode === 409 && /already been used/.test(error.message),
    );
  } finally {
    harness.restore();
  }
});

test('rejects a refund when no captured payment exists', async () => {
  const harness = refundHarness({ payment: null });
  try {
    await assert.rejects(
      () =>
        completeManualRefund({
          orderId: String(ORDER_ID),
          amount: 500,
          reference: 'BANK-TX-5',
          actorId: 'admin_1',
        }),
      (error) => error?.statusCode === 409,
    );
  } finally {
    harness.restore();
  }
});

test('dispatched orders may be refunded but never restore stock', async () => {
  const harness = refundHarness({ orderOverrides: { status: 'dispatched' } });
  try {
    const result = await completeManualRefund({
      orderId: String(ORDER_ID),
      amount: 500,
      reference: 'BANK-TX-6',
      actorId: 'admin_1',
    });
    assert.equal(result.stockDisposition, 'retained');
    assert.equal(result.stockRestoredKg, 0);
    assert.equal(harness.state.stockIncrements, 0);
    assert.equal(harness.state.batchUpdates, 0);
    assert.equal(harness.state.order.stockReservationState, 'reserved');
    assert.equal(harness.state.order.paymentStatus, 'refunded');
  } finally {
    harness.restore();
  }
});

test('delivered orders may be refunded but never restore stock', async () => {
  const harness = refundHarness({ orderOverrides: { status: 'delivered' } });
  try {
    const result = await completeManualRefund({
      orderId: String(ORDER_ID),
      amount: 500,
      reference: 'BANK-TX-7',
      actorId: 'admin_1',
    });
    assert.equal(result.stockDisposition, 'retained');
    assert.equal(harness.state.stockIncrements, 0);
    assert.equal(harness.state.batchUpdates, 0);
    assert.equal(harness.state.order.stockReservationState, 'reserved');
  } finally {
    harness.restore();
  }
});

test('concurrent refund completion restores stock once and rejects the loser', async () => {
  const harness = refundHarness();
  try {
    const results = await Promise.allSettled([
      completeManualRefund({ orderId: String(ORDER_ID), amount: 500, reference: 'BANK-TX-8A', actorId: 'admin_1' }),
      completeManualRefund({ orderId: String(ORDER_ID), amount: 500, reference: 'BANK-TX-8B', actorId: 'admin_2' }),
    ]);

    const fulfilled = results.filter((entry) => entry.status === 'fulfilled');
    const rejected = results.filter((entry) => entry.status === 'rejected');
    assert.equal(fulfilled.length, 1);
    assert.equal(rejected.length, 1);
    assert.equal(rejected[0].reason?.statusCode, 409);
    assert.equal(harness.state.stockIncrements, 5);
    assert.equal(harness.state.order.paymentStatus, 'refunded');
  } finally {
    harness.restore();
  }
});

test('resumes a refund after a crash between stock release and audit write without restoring twice', async () => {
  // Stock was already released by a previous attempt, but the order audit was never written.
  const harness = refundHarness({ reserved: false });
  try {
    const result = await completeManualRefund({
      orderId: String(ORDER_ID),
      amount: 500,
      reference: 'BANK-TX-RESUME',
      actorId: 'admin_1',
    });
    assert.equal(result.stockDisposition, 'restored');
    assert.equal(result.stockRestoredKg, 5);
    assert.equal(harness.state.stockIncrements, 0);
    assert.equal(harness.state.order.paymentStatus, 'refunded');
    assert.equal(harness.state.order.stockReservationState, 'released');
  } finally {
    harness.restore();
  }
});

test('duplicate payment callback on a refunded order changes no stock', async () => {
  const order = makeOrder({ paymentStatus: 'refunded', status: 'delivered', refund: { reference: 'BANK-TX-9' } });
  let decrements = 0;
  const restore = mockModels({
    oFindById: async () => ({ ...order }),
    bFindOneAndUpdate: async () => {
      decrements += 1;
      return null;
    },
    bFindOne: () => ({ select: async () => null }),
  });
  try {
    const result = await finalizeValidPayment({ ...order });
    assert.match(result.redirectUrl, /\/payment\/success/);
    assert.equal(decrements, 0);
  } finally {
    restore();
  }
});

test('rejects a sequential duplicate refund request without restoring twice', async () => {
  const harness = refundHarness();
  try {
    const first = await completeManualRefund({ orderId: String(ORDER_ID), amount: 500, reference: 'BANK-TX-SEQ', actorId: 'admin_1' });
    assert.equal(first.stockDisposition, 'restored');
    await assert.rejects(
      () => completeManualRefund({ orderId: String(ORDER_ID), amount: 500, reference: 'BANK-TX-SEQ', actorId: 'admin_1' }),
      (error) => error?.statusCode === 409,
    );
    assert.equal(harness.state.stockIncrements, 5);
  } finally {
    harness.restore();
  }
});

test('rejects an in-progress refund with different details', async () => {
  const harness = refundHarness({
    reserved: false,
    orderOverrides: {
      refund: {
        status: 'processing',
        amount: 500,
        reference: 'BANK-A',
        completedBy: 'admin_0',
        startedAt: new Date(),
        reservationStateAtClaim: 'reserved',
        stockDisposition: 'pending',
        stockRestoredKg: 0,
      },
    },
  });
  try {
    await assert.rejects(
      () => completeManualRefund({ orderId: String(ORDER_ID), amount: 500, reference: 'BANK-B', actorId: 'admin_1' }),
      (error) => error?.statusCode === 409 && /different details/.test(error.message),
    );
    assert.equal(harness.state.stockIncrements, 0);
  } finally {
    harness.restore();
  }
});

test('a failed processing claim does not release stock', async () => {
  let batchUpdates = 0;
  const restore = mockModels({
    oFindById: async () => makeOrder(),
    oFindOneAndUpdate: async () => null,
    bUpdateOne: async () => {
      batchUpdates += 1;
      return { modifiedCount: 1 };
    },
    pFindOne: async () => ({ amount: 500 }),
  });
  try {
    await assert.rejects(
      () => completeManualRefund({ orderId: String(ORDER_ID), amount: 500, reference: 'BANK-TX-CLAIM', actorId: 'admin_1' }),
      (error) => error?.statusCode === 409,
    );
    assert.equal(batchUpdates, 0);
  } finally {
    restore();
  }
});

// ---------------------------------------------------------------------------
// Revenue
// ---------------------------------------------------------------------------

function mockRevenueAggregates({ gross, refunded, refundMatch }) {
  const restore = mockModels({
    pAggregate: async () => [{ total: gross }],
    oAggregate: async (pipeline) => {
      Object.assign(refundMatch, pipeline[0].$match);
      return [{ total: refunded }];
    },
  });
  return restore;
}

test('refund pending does not reduce net revenue', async () => {
  const match = {};
  const restore = mockRevenueAggregates({ gross: 100, refunded: 0, refundMatch: match });
  try {
    const summary = await getRevenueSummary();
    assert.deepEqual(summary, { grossRevenueBdt: 100, netRevenueBdt: 100 });
    assert.equal(match.paymentStatus, 'refunded');
  } finally {
    restore();
  }
});

test('completed refunds reduce net revenue but never gross revenue', async () => {
  const match = {};
  const restore = mockRevenueAggregates({ gross: 100, refunded: 40, refundMatch: match });
  try {
    const summary = await getRevenueSummary();
    assert.equal(summary.grossRevenueBdt, 100);
    assert.equal(summary.netRevenueBdt, 60);
  } finally {
    restore();
  }
});

// ---------------------------------------------------------------------------
// Batch cancellation and shared sold predicate
// ---------------------------------------------------------------------------

test('batch cancellation keeps unpaid orders unpaid and marks paid orders refund pending', async () => {
  const updates = [];
  const restore = mockModels({
    oUpdateMany: async (filter, update) => {
      updates.push({ filter, update });
      return { modifiedCount: 1 };
    },
  });
  try {
    await cancelOrdersForCancelledBatch(BATCH_ID, []);

    const unpaid = updates.find((entry) => entry.filter.paymentStatus === 'unpaid');
    assert.equal(unpaid.update.$set.status, 'cancelled');
    assert.equal(unpaid.update.$set.paymentStatus, undefined);

    const paid = updates.filter((entry) => entry.filter.paymentStatus === 'paid');
    assert.ok(paid.length >= 1);
    for (const entry of paid) {
      assert.equal(entry.update.$set.paymentStatus, 'refund_pending');
    }
  } finally {
    restore();
  }
});

test('batch cancellation never creates refund_pending for unpaid orders', async () => {
  const updates = [];
  const restore = mockModels({
    oUpdateMany: async (filter, update) => {
      updates.push({ filter, update });
      return { modifiedCount: 1 };
    },
  });
  try {
    await cancelOrdersForCancelledBatch(BATCH_ID, [ORDER_ID]);
    for (const entry of updates) {
      if (entry.update.$set?.paymentStatus === 'refund_pending') {
        assert.notEqual(entry.filter.paymentStatus, 'unpaid');
      }
    }
  } finally {
    restore();
  }
});

test('sold quantity predicate is shared by admin and operator calculations', () => {
  assert.equal(orderCountsAsSold({ status: 'confirmed', paymentStatus: 'paid' }), true);
  assert.equal(orderCountsAsSold({ status: 'dispatched', paymentStatus: 'refund_pending' }), true);
  assert.equal(orderCountsAsSold({ status: 'delivered', paymentStatus: 'refunded' }), false);
  assert.equal(orderCountsAsSold({ status: 'cancelled', paymentStatus: 'paid' }), false);
  assert.equal(orderCountsAsSold({ status: 'pending', paymentStatus: 'unpaid' }), false);
  assert.equal(orderCountsAsSold({}), false);
});
