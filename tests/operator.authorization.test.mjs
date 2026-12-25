import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import mongoose from 'mongoose';

import { BatchModel } from '../dist/modules/batch/batch.model.js';
import { OrderModel } from '../dist/modules/order/order.model.js';
import { PaymentModel } from '../dist/modules/payment/payment.model.js';
import { getOperatorBatchOrders } from '../dist/modules/batch/batch.service.js';
import { createOperatorRouter } from '../dist/modules/operator/operator.route.js';
import { createBatchRouter } from '../dist/modules/batch/batch.route.js';
import { verifyAdmin } from '../dist/middlewares/verifyAdmin.js';
import { verifyVerifiedOperator } from '../dist/middlewares/verifyOperator.js';

const BATCH_ID = new mongoose.Types.ObjectId('65f100000000000000000002');
const BATCH_ID_HEX = BATCH_ID.toHexString();

const UNVERIFIED_OPERATOR = {
  id: 'user_1',
  email: 'op@example.com',
  name: 'Operator',
  role: 'operator',
  farmName: 'Farm',
  isVerified: false,
};
const VERIFIED_OPERATOR = { ...UNVERIFIED_OPERATOR, isVerified: true };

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
    bFindById: BatchModel.findById,
    oFind: OrderModel.find,
    oAggregate: OrderModel.aggregate,
    pAggregate: PaymentModel.aggregate,
  };
  BatchModel.findById = impl.bFindById ?? originals.bFindById;
  OrderModel.find = impl.oFind ?? originals.oFind;
  OrderModel.aggregate = impl.oAggregate ?? originals.oAggregate;
  PaymentModel.aggregate = impl.pAggregate ?? originals.pAggregate;

  return () => {
    BatchModel.findById = originals.bFindById;
    OrderModel.find = originals.oFind;
    OrderModel.aggregate = originals.oAggregate;
    PaymentModel.aggregate = originals.pAggregate;
  };
}

function runMiddleware(middleware, req) {
  return new Promise((resolve) => middleware(req, {}, (error) => resolve(error ?? null)));
}

async function withServer(app, fn) {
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

function makeApp(mountPath, router, authUser) {
  const app = express();
  app.use((req, _res, next) => {
    if (authUser) req.authUser = authUser;
    next();
  });
  app.use(mountPath, router);
  app.use((error, _req, res, _next) => {
    res.status(typeof error?.statusCode === 'number' ? error.statusCode : 500).json({
      message: typeof error?.message === 'string' ? error.message : 'error',
    });
  });
  return app;
}

// ---------------------------------------------------------------------------
// Middleware
// ---------------------------------------------------------------------------

test('verifyVerifiedOperator rejects unauthenticated, non-operator and unverified operators', async () => {
  assert.equal((await runMiddleware(verifyVerifiedOperator, {}))?.statusCode, 401);
  assert.equal((await runMiddleware(verifyVerifiedOperator, { authUser: { role: 'user', isVerified: true } }))?.statusCode, 403);
  assert.equal((await runMiddleware(verifyVerifiedOperator, { authUser: UNVERIFIED_OPERATOR }))?.statusCode, 403);
  assert.equal(await runMiddleware(verifyVerifiedOperator, { authUser: VERIFIED_OPERATOR }), null);
});

test('verifyAdmin still allows admins and rejects operators', async () => {
  assert.equal(await runMiddleware(verifyAdmin, { authUser: { role: 'admin' } }), null);
  assert.equal((await runMiddleware(verifyAdmin, { authUser: VERIFIED_OPERATOR }))?.statusCode, 403);
});

// ---------------------------------------------------------------------------
// Route gating (buyer-sensitive endpoints)
// ---------------------------------------------------------------------------

test('unverified operator is denied on stats, orders and order details routes', async () => {
  const router = createOperatorRouter((_req, _res, next) => next());
  const app = makeApp('/api/operator', router, UNVERIFIED_OPERATOR);

  await withServer(app, async (baseUrl) => {
    for (const path of ['/api/operator/stats', '/api/operator/orders', '/api/operator/orders/details?tranId=KH_1']) {
      const response = await fetch(`${baseUrl}${path}`);
      assert.equal(response.status, 403, path);
    }
  });
});

test('operator routes remain closed without authentication', async () => {
  const router = createOperatorRouter((_req, _res, next) => next());
  const app = makeApp('/api/operator', router, null);

  await withServer(app, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/operator/stats`);
    assert.equal(response.status, 401);
  });
});

test('unverified operator is denied on the batch buyer-orders route', async () => {
  const router = createBatchRouter((_req, _res, next) => next());
  const app = makeApp('/api/batches', router, UNVERIFIED_OPERATOR);

  await withServer(app, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/batches/${BATCH_ID_HEX}/orders`);
    assert.equal(response.status, 403);
  });
});

// ---------------------------------------------------------------------------
// Service-level enforcement and data scoping
// ---------------------------------------------------------------------------

test('getOperatorBatchOrders rejects an unverified operator before any query', async () => {
  let batchReads = 0;
  const restore = mockModels({
    bFindById: async () => {
      batchReads += 1;
      return makeBatchDoc();
    },
  });
  try {
    await assert.rejects(
      () => getOperatorBatchOrders(UNVERIFIED_OPERATOR, BATCH_ID_HEX),
      (error) => error?.statusCode === 403,
    );
    assert.equal(batchReads, 0);
  } finally {
    restore();
  }
});

test('getOperatorBatchOrders denies a verified operator who does not own the batch', async () => {
  let orderReads = 0;
  const restore = mockModels({
    bFindById: async () => makeBatchDoc({ operatorEmail: 'other@example.com' }),
    oFind: () => {
      orderReads += 1;
      return { sort: () => ({ lean: async () => [] }) };
    },
  });
  try {
    await assert.rejects(
      () => getOperatorBatchOrders(VERIFIED_OPERATOR, BATCH_ID_HEX),
      (error) => error?.statusCode === 403,
    );
    assert.equal(orderReads, 0);
  } finally {
    restore();
  }
});

test('getOperatorBatchOrders returns scoped buyer rows and consistent revenue for the owner', async () => {
  const orders = [
    { _id: 'o1', buyerName: 'Buyer One', buyerPhone: '01700000001', deliveryDistrict: 'Dhaka', deliveryAddress: 'A', quantityKg: 3, totalAmount: 300, status: 'confirmed', paymentStatus: 'paid', createdAt: new Date('2026-01-02') },
    { _id: 'o2', buyerName: 'Buyer Two', buyerPhone: '01700000002', deliveryDistrict: 'Dhaka', deliveryAddress: 'B', quantityKg: 2, totalAmount: 200, status: 'dispatched', paymentStatus: 'refund_pending', createdAt: new Date('2026-01-03') },
    { _id: 'o3', buyerName: 'Buyer Three', buyerPhone: '01700000003', deliveryDistrict: 'Dhaka', deliveryAddress: 'C', quantityKg: 4, totalAmount: 400, status: 'delivered', paymentStatus: 'refunded', createdAt: new Date('2026-01-04') },
  ];
  const restore = mockModels({
    bFindById: async () => makeBatchDoc(),
    oFind: () => ({ sort: () => ({ lean: async () => orders }) }),
    pAggregate: async () => [{ total: 900 }],
    oAggregate: async () => [{ total: 400 }],
  });
  try {
    const result = await getOperatorBatchOrders(VERIFIED_OPERATOR, BATCH_ID_HEX);
    assert.equal(result.orders.length, 3);
    assert.equal(result.summary.totalKgSold, 5); // paid + refund_pending, refunded excluded
    assert.equal(result.summary.revenueBdt, 900); // gross
    assert.equal(result.summary.netRevenueBdt, 500); // 900 - 400 completed refund
    assert.equal(result.summary.kgLeft, 50);
    assert.equal(Object.hasOwn(result.summary, 'buyerPhone'), false);
  } finally {
    restore();
  }
});
