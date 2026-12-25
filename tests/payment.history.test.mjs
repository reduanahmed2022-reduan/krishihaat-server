import test from 'node:test';
import assert from 'node:assert/strict';
import { PaymentModel } from '../dist/modules/payment/payment.model.js';
import { listMyPayments } from '../dist/modules/payment/payment.service.js';

function makePaymentDoc(overrides = {}) {
  return {
    _id: { toString: () => 'pay_1' },
    orderId: { toString: () => 'ord_1' },
    batchId: { toString: () => 'batch_1' },
    tranId: 'KH_TEST_1',
    valId: 'VAL_1',
    amount: 100,
    currency: 'BDT',
    status: 'VALID',
    cardType: 'VISA',
    buyerEmail: 'buyer@example.com',
    operatorEmail: 'op@example.com',
    cropName: 'Rice',
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    ...overrides,
  };
}

function mockFind(docs, capture) {
  const original = PaymentModel.find;
  PaymentModel.find = (filter) => {
    capture.filter = filter;
    return {
      sort(sortArg) {
        capture.sort = sortArg;
        return {
          async limit(n) {
            capture.limit = n;
            return docs;
          },
        };
      },
    };
  };
  return () => {
    PaymentModel.find = original;
  };
}

test('listMyPayments returns only the authenticated buyer records (buyerEmail filter, normalized)', async () => {
  const capture = {};
  const docs = [makePaymentDoc({ buyerEmail: 'buyer@example.com' })];
  const restore = mockFind(docs, capture);
  try {
    const result = await listMyPayments({ email: 'Buyer@Example.com ' });

    assert.deepEqual(capture.filter, { buyerEmail: 'buyer@example.com' });
    assert.deepEqual(capture.sort, { createdAt: -1 });
    assert.equal(capture.limit, 200);
    assert.equal(result.length, 1);
    assert.equal(result[0].buyerEmail, 'buyer@example.com');
    assert.equal(result[0].tranId, 'KH_TEST_1');
    assert.equal(result[0].id, 'pay_1');
  } finally {
    restore();
  }
});

test('listMyPayments scopes query to authenticated buyer (other buyer records not returned)', async () => {
  const capture = {};
  const otherBuyerDoc = makePaymentDoc({ _id: { toString: () => 'pay_other' }, buyerEmail: 'other@example.com', tranId: 'KH_OTHER' });
  const restore = mockFind([], capture); // DB returns no matches for buyer filter
  // Also prove filtering logic by simulating a DB that would only return matching buyerEmail.
  restore();
  const capture2 = {};
  const restore2 = mockFind([otherBuyerDoc], capture2);
  // We override to simulate DB-side filtering behavior based on captured filter.
  restore2();
  const capture3 = {};
  const original = PaymentModel.find;
  PaymentModel.find = (filter) => {
    capture3.filter = filter;
    return {
      sort() {
        return {
          async limit() {
            return [otherBuyerDoc].filter((d) => d.buyerEmail === filter.buyerEmail);
          },
        };
      },
    };
  };
  try {
    const result = await listMyPayments({ email: 'buyer@example.com' });
    assert.deepEqual(capture3.filter, { buyerEmail: 'buyer@example.com' });
    assert.deepEqual(result, []);
  } finally {
    PaymentModel.find = original;
  }
});

test('listMyPayments returns empty array when buyer has no payments', async () => {
  const capture = {};
  const restore = mockFind([], capture);
  try {
    const result = await listMyPayments({ email: 'nobody@example.com' });
    assert.deepEqual(capture.filter, { buyerEmail: 'nobody@example.com' });
    assert.deepEqual(result, []);
  } finally {
    restore();
  }
});

test('listMyPayments returns empty array for missing/invalid email without querying', async () => {
  const original = PaymentModel.find;
  let findCalls = 0;
  PaymentModel.find = () => {
    findCalls += 1;
    throw new Error('should not query');
  };
  try {
    assert.deepEqual(await listMyPayments({ email: '' }), []);
    assert.deepEqual(await listMyPayments({ email: '   ' }), []);
    assert.deepEqual(await listMyPayments({ email: undefined }), []);
    assert.deepEqual(await listMyPayments({ email: null }), []);
    assert.equal(findCalls, 0);
  } finally {
    PaymentModel.find = original;
  }
});
