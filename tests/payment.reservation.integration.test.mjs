import test from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';

const REQUIRED_DB = 'krishihaat_sandbox';

function getMongoUri() {
  const uri = (process.env.MONGODB_URI || '').trim();
  if (!uri) throw new Error('MONGODB_URI is required.');
  return uri;
}

function assertSandboxUri(uri) {
  const parsed = new URL(uri);
  const dbName = (parsed.pathname || '').replace(/^\//, '').split('?')[0];
  if (dbName !== REQUIRED_DB) throw new Error(`Refusing to run: database must be exactly "${REQUIRED_DB}".`);
  return dbName;
}

async function connect() {
  const uri = getMongoUri();
  assertSandboxUri(uri);
  await mongoose.connect(uri, {
    serverSelectionTimeoutMS: 10000,
    connectTimeoutMS: 10000,
    socketTimeoutMS: 45000,
  });
  const effective = mongoose.connection.db?.databaseName;
  if (effective !== REQUIRED_DB) {
    throw new Error(`Refusing to run: connected database is not "${REQUIRED_DB}".`);
  }
}

function rid(prefix) { return `${prefix}_${Date.now()}_${Math.random().toString(16).slice(2, 10)}`; }

async function loadModels() {
  const { OrderModel } = await import('../dist/modules/order/order.model.js');
  const { BatchModel } = await import('../dist/modules/batch/batch.model.js');
  const { finalizeValidPayment } = await import('../dist/modules/payment/payment.service.js');
  return { OrderModel, BatchModel, finalizeValidPayment };
}

function batchDoc(runId, overrides = {}) {
  return {
    cropId: new mongoose.Types.ObjectId(),
    cropName: 'Rice',
    category: 'Rice & Grain',
    title: `Test Batch ${runId}`,
    description: `Integration test batch ${runId}`,
    image: 'https://example.com/x.jpg',
    district: 'Dhaka',
    harvestDate: new Date('2027-01-01'),
    totalKg: 100,
    availableKg: 20,
    pricePerKg: 10,
    minOrderKg: 1,
    deliveryCharge: 0,
    status: 'open',
    operatorName: 'Operator',
    operatorEmail: `op_${runId}_${rid('e')}@test.local`,
    farmName: `Farm ${runId}`,
    reservedOrderIds: [],
    ...overrides,
  };
}

function orderDoc(runId, batch, overrides = {}) {
  return {
    batchId: batch._id,
    batchTitle: batch.title,
    cropName: batch.cropName,
    image: batch.image,
    harvestDate: batch.harvestDate,
    operatorEmail: batch.operatorEmail,
    farmName: batch.farmName,
    buyerName: `Buyer ${runId}`,
    buyerEmail: `buyer_${runId}_${rid('b')}@test.local`,
    buyerPhone: '01700000000',
    deliveryAddress: `Address ${runId}`,
    deliveryDistrict: 'Dhaka',
    quantityKg: 5,
    pricePerKg: batch.pricePerKg,
    deliveryCharge: batch.deliveryCharge,
    totalAmount: 50,
    status: 'pending',
    paymentStatus: 'unpaid',
    tranId: `${runId}_${rid('KH')}`,
    ...overrides,
  };
}

async function cleanup({ OrderModel, BatchModel }, ids) {
  if (ids.orderIds.length) await OrderModel.deleteMany({ _id: { $in: ids.orderIds } });
  if (ids.batchIds.length) await BatchModel.deleteMany({ _id: { $in: ids.batchIds } });
}

async function safeDisconnect() {
  try {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }
  } catch (error) {
    console.error('[test] mongoose.disconnect failed:', error instanceof Error ? error.message : String(error));
    return error;
  }
  return undefined;
}

function logStage(stage, details = {}) {
  console.error(`[test] ${stage} ${JSON.stringify(details)}`);
}

function isAssertionError(error) {
  return !!error && typeof error === 'object' && (error.code === 'ERR_ASSERTION' || error.name === 'AssertionError');
}

function errorKind(error) {
  if (isAssertionError(error)) return 'assertion';
  const name = String(error?.name || '');
  const msg = String(error?.message || '');
  if (name.includes('Timeout') || msg.toLowerCase().includes('timed out')) return 'timeout';
  return 'mongo_or_runtime';
}

async function withSubtestCleanup(name, models, fn) {
  const ids = { orderIds: [], batchIds: [] };
  let primaryError;
  try {
    await fn(ids);
  } catch (error) {
    primaryError = error;
    console.error(`[test] ${name} failed (${errorKind(error)}):`, error instanceof Error ? error.stack || error.message : String(error));
    throw error;
  } finally {
    try {
      await cleanup(models, ids);
    } catch (cleanupError) {
      console.error(`[test] ${name} cleanup failed:`, cleanupError instanceof Error ? cleanupError.message : String(cleanupError));
      if (!primaryError) throw cleanupError;
    }
  }
}

test('Phase D isolated MongoDB integration (krishihaat_sandbox only)', async (t) => {
  const runId = rid('run');
  let models;
  let primaryError;
  console.error(`[test] runId=${runId}`);

  try {
    await connect();
    models = await loadModels();

    try {
      await t.test('1) concurrent reservations for same order => one decrement', async () => {
        await withSubtestCleanup('test1', models, async (ids) => {
          const { OrderModel, BatchModel, finalizeValidPayment } = models;
          logStage('test1:create');
          const batch = await BatchModel.create(batchDoc(runId, { availableKg: 20, totalKg: 20 }));
          ids.batchIds.push(batch._id);
          const order = await OrderModel.create(orderDoc(runId, batch, { quantityKg: 5, totalAmount: 50 }));
          ids.orderIds.push(order._id);

          logStage('test1:finalize-concurrent');
          await Promise.all([finalizeValidPayment(order), finalizeValidPayment(order)]);

          const freshBatch = await BatchModel.findById(batch._id).lean();
          const freshOrder = await OrderModel.findById(order._id).lean();
          assert.equal(freshBatch.availableKg, 15);
          assert.equal((freshBatch.reservedOrderIds || []).map(String).filter((id) => id === String(order._id)).length, 1);
          assert.equal(freshOrder.status, 'confirmed');
          assert.equal(freshOrder.paymentStatus, 'paid');
          assert.equal(freshOrder.stockReservationState, 'reserved');
        });
      });

      await t.test('2) two orders compete for remaining inventory', async () => {
        await withSubtestCleanup('test2', models, async (ids) => {
          const { OrderModel, BatchModel, finalizeValidPayment } = models;
          logStage('test2:create');
          const batch = await BatchModel.create(batchDoc(runId, { availableKg: 5, totalKg: 5 }));
          ids.batchIds.push(batch._id);
          const o1 = await OrderModel.create(orderDoc(runId, batch, { quantityKg: 5, totalAmount: 50, tranId: `${runId}_${rid('KH')}` }));
          const o2 = await OrderModel.create(orderDoc(runId, batch, { quantityKg: 5, totalAmount: 50, tranId: `${runId}_${rid('KH')}` }));
          ids.orderIds.push(o1._id, o2._id);

          logStage('test2:finalize-concurrent');
          await Promise.all([finalizeValidPayment(o1), finalizeValidPayment(o2)]);

          const freshBatch = await BatchModel.findById(batch._id).lean();
          const orders = await OrderModel.find({ _id: { $in: [o1._id, o2._id] } }).lean();
          const paid = orders.filter((o) => o.paymentStatus === 'paid' && o.status === 'confirmed');
          const refunded = orders.filter((o) => o.paymentStatus === 'refund_pending' && o.status === 'cancelled');
          assert.equal(freshBatch.availableKg, 0);
          assert.equal((freshBatch.reservedOrderIds || []).length, 1);
          assert.equal(paid.length, 1);
          assert.equal(refunded.length, 1);
          assert.equal(refunded[0].stockReservationState, 'released');
          assert.equal(paid[0].stockReservationState, 'reserved');
        });
      });

      // NOTE: Tests 3-4 simulate database state snapshots (interrupted reservation states),
      // not actual process crashes or real crash interleavings between statements.
      await t.test('3) retry after decrement but before marker update', async () => {
        await withSubtestCleanup('test3', models, async (ids) => {
          const { OrderModel, BatchModel, finalizeValidPayment } = models;
          logStage('test3:create');
          const batch = await BatchModel.create(batchDoc(runId, { availableKg: 10, totalKg: 10 }));
          ids.batchIds.push(batch._id);
          const order = await OrderModel.create(orderDoc(runId, batch, { quantityKg: 4, totalAmount: 40, status: 'confirmed', paymentStatus: 'paid', stockReservationState: 'pending' }));
          ids.orderIds.push(order._id);
          // Simulate crash window 2: decrement applied, marker not updated.
          await BatchModel.updateOne({ _id: batch._id }, { $inc: { availableKg: -4 }, $addToSet: { reservedOrderIds: order._id } });

          logStage('test3:finalize-retry');
          await finalizeValidPayment(order);

          const freshBatch = await BatchModel.findById(batch._id).lean();
          const freshOrder = await OrderModel.findById(order._id).lean();
          assert.equal(freshBatch.availableKg, 6);
          assert.equal((freshBatch.reservedOrderIds || []).map(String).filter((id) => id === String(order._id)).length, 1);
          assert.equal(freshOrder.stockReservationState, 'reserved');
        });
      });

      await t.test('4) retry after claim but before inventory decrement', async () => {
        await withSubtestCleanup('test4', models, async (ids) => {
          const { OrderModel, BatchModel, finalizeValidPayment } = models;
          logStage('test4:create');
          const batch = await BatchModel.create(batchDoc(runId, { availableKg: 10, totalKg: 10 }));
          ids.batchIds.push(batch._id);
          const order = await OrderModel.create(orderDoc(runId, batch, { quantityKg: 3, totalAmount: 30, status: 'confirmed', paymentStatus: 'paid', stockReservationState: 'pending' }));
          ids.orderIds.push(order._id);

          logStage('test4:finalize-retry');
          await finalizeValidPayment(order);

          const freshBatch = await BatchModel.findById(batch._id).lean();
          const freshOrder = await OrderModel.findById(order._id).lean();
          assert.equal(freshBatch.availableKg, 7);
          assert.equal((freshBatch.reservedOrderIds || []).map(String).filter((id) => id === String(order._id)).length, 1);
          assert.equal(freshOrder.stockReservationState, 'reserved');
        });
      });

      await t.test('5) repeated retries after successful reservation', async () => {
        await withSubtestCleanup('test5', models, async (ids) => {
          const { OrderModel, BatchModel, finalizeValidPayment } = models;
          logStage('test5:create');
          const batch = await BatchModel.create(batchDoc(runId, { availableKg: 10, totalKg: 10 }));
          ids.batchIds.push(batch._id);
          const order = await OrderModel.create(orderDoc(runId, batch, { quantityKg: 2, totalAmount: 20 }));
          ids.orderIds.push(order._id);

          logStage('test5:finalize-repeat');
          await finalizeValidPayment(order);
          await finalizeValidPayment(order);
          await finalizeValidPayment(order);

          const freshBatch = await BatchModel.findById(batch._id).lean();
          const freshOrder = await OrderModel.findById(order._id).lean();
          assert.equal(freshBatch.availableKg, 8);
          assert.equal((freshBatch.reservedOrderIds || []).map(String).filter((id) => id === String(order._id)).length, 1);
          assert.equal(freshOrder.stockReservationState, 'reserved');
        });
      });

      await t.test('6) legacy order with missing reservation marker is not auto-reserved', async () => {
        await withSubtestCleanup('test6', models, async (ids) => {
          const { OrderModel, BatchModel, finalizeValidPayment } = models;
          logStage('test6:create');
          const batch = await BatchModel.create(batchDoc(runId, { availableKg: 10, totalKg: 10 }));
          ids.batchIds.push(batch._id);
          const order = await OrderModel.create(orderDoc(runId, batch, { quantityKg: 2, totalAmount: 20, status: 'confirmed', paymentStatus: 'paid' })); // no stockReservationState
          ids.orderIds.push(order._id);

          logStage('test6:finalize');
          await finalizeValidPayment(order);

          const freshBatch = await BatchModel.findById(batch._id).lean();
          const freshOrder = await OrderModel.findById(order._id).lean();
          assert.equal(freshBatch.availableKg, 10);
          assert.equal((freshBatch.reservedOrderIds || []).length, 0);
          assert.equal(freshOrder.stockReservationState, undefined);
        });
      });

      await t.test('7) insufficient inventory => cancelled/refund_pending/released', async () => {
        await withSubtestCleanup('test7', models, async (ids) => {
          const { OrderModel, BatchModel, finalizeValidPayment } = models;
          logStage('test7:create');
          const batch = await BatchModel.create(batchDoc(runId, { availableKg: 1, totalKg: 1 }));
          ids.batchIds.push(batch._id);
          const order = await OrderModel.create(orderDoc(runId, batch, { quantityKg: 5, totalAmount: 50 }));
          ids.orderIds.push(order._id);

          logStage('test7:finalize');
          await finalizeValidPayment(order);

          const freshBatch = await BatchModel.findById(batch._id).lean();
          const freshOrder = await OrderModel.findById(order._id).lean();
          assert.equal(freshBatch.availableKg, 1);
          assert.equal((freshBatch.reservedOrderIds || []).length, 0);
          assert.equal(freshOrder.status, 'cancelled');
          assert.equal(freshOrder.paymentStatus, 'refund_pending');
          assert.equal(freshOrder.stockReservationState, 'released');
        });
      });

      await t.test('8) batch cancellation while reservation pending: no decrement, no unsafe auto-reserve', async () => {
        await withSubtestCleanup('test8', models, async (ids) => {
          const { OrderModel, BatchModel, finalizeValidPayment } = models;
          logStage('test8:create');
          const batch = await BatchModel.create(batchDoc(runId, { availableKg: 10, totalKg: 10 }));
          ids.batchIds.push(batch._id);
          const order = await OrderModel.create(orderDoc(runId, batch, { quantityKg: 2, totalAmount: 20, status: 'confirmed', paymentStatus: 'paid', stockReservationState: 'pending' }));
          ids.orderIds.push(order._id);

          // Simulate app batch-cancel effect (no stock release / no reservation marker update).
          logStage('test8:simulate-batch-cancel');
          await OrderModel.updateMany({ batchId: batch._id, status: 'confirmed' }, { $set: { status: 'cancelled', paymentStatus: 'refund_pending' } });
          await BatchModel.updateOne({ _id: batch._id }, { $set: { status: 'cancelled' } });

          logStage('test8:finalize');
          await finalizeValidPayment(order);

          logStage('test8:read-state');
          const freshBatch = await BatchModel.findById(batch._id).lean();
          const freshOrder = await OrderModel.findById(order._id).lean();
          const actual = {
            availableKg: freshBatch?.availableKg,
            reservedOrderIdsCount: (freshBatch?.reservedOrderIds || []).length,
            status: freshOrder?.status,
            paymentStatus: freshOrder?.paymentStatus,
            stockReservationState: freshOrder?.stockReservationState,
          };
          logStage('test8:actual', actual);

          assert.equal(freshBatch.availableKg, 10, `expected availableKg=10 actual=${actual.availableKg}`);
          assert.equal((freshBatch.reservedOrderIds || []).length, 0, `expected reservedOrderIdsCount=0 actual=${actual.reservedOrderIdsCount}`);
          assert.equal(freshOrder.status, 'cancelled', `expected status=cancelled actual=${actual.status}`);
          assert.equal(freshOrder.paymentStatus, 'refund_pending', `expected paymentStatus=refund_pending actual=${actual.paymentStatus}`);
          assert.equal(freshOrder.stockReservationState, 'released', `expected stockReservationState=released actual=${actual.stockReservationState}`);
        });
      });
    } catch (error) {
      primaryError = error;
      throw error;
    } finally {
      const disconnectError = await safeDisconnect();
      if (disconnectError && !primaryError) throw disconnectError;
    }
  } catch (error) {
    primaryError = primaryError || error;
    throw primaryError;
  } finally {
    // Final safety net: ensure disconnect is attempted even if failures occur before model loading.
    await safeDisconnect();
  }
});
