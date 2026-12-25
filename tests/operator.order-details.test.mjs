import test from 'node:test';
import assert from 'node:assert/strict';

import { OrderModel } from '../dist/modules/order/order.model.js';
import { getOperatorOrderDetails } from '../dist/modules/operator/operator.controller.js';

function makeReq(query) {
  return { query, authUser: { email: 'Op@Example.com' } };
}

function makeRes() {
  return {
    statusCode: null,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
}

function run(handler, req) {
  return new Promise((resolve, reject) => {
    const res = makeRes();
    // The success path never calls next(); resolve when the response is sent.
    res.json = (payload) => {
      res.body = payload;
      resolve(res);
      return res;
    };
    handler(req, res, (error) => (error ? reject(error) : resolve(res)));
  });
}

function withFindOne(mock) {
  const original = OrderModel.findOne;
  OrderModel.findOne = mock;
  return () => {
    OrderModel.findOne = original;
  };
}

test('operator order details: missing tranId => 400 without a DB query', async () => {
  let queried = false;
  const restore = withFindOne(() => {
    queried = true;
    return { lean: async () => null };
  });
  try {
    await assert.rejects(
      () => run(getOperatorOrderDetails, makeReq({})),
      (error) => error?.statusCode === 400,
    );
    assert.equal(queried, false);
  } finally {
    restore();
  }
});

test('operator order details: non-string tranId => 400', async () => {
  await assert.rejects(
    () => run(getOperatorOrderDetails, makeReq({ tranId: ['a', 'b'] })),
    (error) => error?.statusCode === 400,
  );
});

test('operator order details: overlong tranId => 400', async () => {
  await assert.rejects(
    () => run(getOperatorOrderDetails, makeReq({ tranId: 'x'.repeat(101) })),
    (error) => error?.statusCode === 400,
  );
});

test('operator order details: scopes query by trimmed tranId and authenticated operator email', async () => {
  let filter = null;
  const record = { _id: 'record_1', tranId: 'KH_1', batchTitle: 'Batch' };
  const restore = withFindOne((query) => {
    filter = query;
    return { lean: async () => record };
  });
  try {
    const res = await run(getOperatorOrderDetails, makeReq({ tranId: '  KH_1  ' }));
    assert.deepEqual(filter, { tranId: 'KH_1', operatorEmail: 'op@example.com' });
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.success, true);
    assert.equal(res.body.data.id, 'record_1');
  } finally {
    restore();
  }
});

test('operator order details: unknown or non-owned order => 404', async () => {
  const restore = withFindOne(() => ({ lean: async () => null }));
  try {
    await assert.rejects(
      () => run(getOperatorOrderDetails, makeReq({ tranId: 'KH_UNKNOWN' })),
      (error) => error?.statusCode === 404,
    );
  } finally {
    restore();
  }
});
