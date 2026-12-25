import test from 'node:test';
import assert from 'node:assert/strict';

import { env } from '../dist/config/env.js';
import { initPaymentForOrder } from '../dist/modules/payment/payment.service.js';

const ORDER = {
  id: '65f100000000000000000001',
  tranId: 'KH_TEST_1',
  totalAmount: 500,
  cropName: 'Rice',
  batchTitle: 'Rice Batch',
  buyerName: 'Buyer',
  buyerEmail: 'buyer@example.com',
  buyerPhone: '01700000000',
  deliveryAddress: 'Dhaka',
  deliveryDistrict: 'Dhaka',
};

function mockEnv(overrides = {}) {
  const originals = {
    NODE_ENV: env.NODE_ENV,
    PORT: env.PORT,
    BETTER_AUTH_URL: env.BETTER_AUTH_URL,
    PAYMENT_CALLBACK_BASE_URL: env.PAYMENT_CALLBACK_BASE_URL,
    SSLCOMMERZ_STORE_ID: env.SSLCOMMERZ_STORE_ID,
    SSLCOMMERZ_STORE_PASSWORD: env.SSLCOMMERZ_STORE_PASSWORD,
    SSLCOMMERZ_IS_SANDBOX: env.SSLCOMMERZ_IS_SANDBOX,
  };
  Object.assign(env, overrides);
  return () => Object.assign(env, originals);
}

function mockFetch(handler) {
  const original = globalThis.fetch;
  globalThis.fetch = handler;
  return () => {
    globalThis.fetch = original;
  };
}

function captureInit(hostname = 'sandbox.sslcommerz.com') {
  const captured = { url: '', body: null };
  const restoreFetch = mockFetch(async (url, init) => {
    captured.url = String(url);
    captured.body = new URLSearchParams(init.body);
    return {
      ok: true,
      status: 200,
      async json() {
        return { status: 'SUCCESS', GatewayPageURL: `https://${hostname}/EasyCheckOut/test`, sessionkey: 'session' };
      },
    };
  });
  return { captured, restoreFetch };
}

test('payment init: missing configuration rejects with 503 and no gateway call', async () => {
  const restoreEnv = mockEnv({ SSLCOMMERZ_STORE_ID: '', SSLCOMMERZ_STORE_PASSWORD: '' });
  let fetchCalls = 0;
  const restoreFetch = mockFetch(async () => {
    fetchCalls += 1;
    throw new Error('gateway must not be called');
  });
  try {
    await assert.rejects(
      () => initPaymentForOrder(ORDER),
      (error) => error?.statusCode === 503 && /not configured/.test(error.message),
    );
    assert.equal(fetchCalls, 0);
  } finally {
    restoreFetch();
    restoreEnv();
  }
});

test('payment init: sandbox configuration builds the sandbox session request', async () => {
  const restoreEnv = mockEnv({
    NODE_ENV: 'development',
    SSLCOMMERZ_STORE_ID: 'test_store',
    SSLCOMMERZ_STORE_PASSWORD: 'test_pass',
    SSLCOMMERZ_IS_SANDBOX: 'true',
    PAYMENT_CALLBACK_BASE_URL: 'https://api.example.com/',
    BETTER_AUTH_URL: 'http://localhost:5001',
  });
  const { captured, restoreFetch } = captureInit();
  try {
    const result = await initPaymentForOrder(ORDER);
    assert.equal(new URL(captured.url).hostname, 'sandbox.sslcommerz.com');
    assert.equal(captured.body.get('tran_id'), 'KH_TEST_1');
    assert.equal(captured.body.get('total_amount'), '500.00');
    assert.equal(captured.body.get('currency'), 'BDT');
    assert.equal(captured.body.get('success_url'), 'https://api.example.com/api/payment/success');
    assert.equal(captured.body.get('fail_url'), 'https://api.example.com/api/payment/fail');
    assert.equal(captured.body.get('cancel_url'), 'https://api.example.com/api/payment/cancel');
    assert.equal(captured.body.get('ipn_url'), 'https://api.example.com/api/payment/ipn');
    assert.equal(captured.body.get('value_a'), ORDER.id);
    assert.equal(result.tranId, 'KH_TEST_1');
    assert.match(result.gatewayUrl, /sandbox\.sslcommerz\.com/);
  } finally {
    restoreFetch();
    restoreEnv();
  }
});

test('payment init: callback base falls back to BETTER_AUTH_URL, then to the server port', async () => {
  const restoreEnv = mockEnv({
    SSLCOMMERZ_STORE_ID: 'test_store',
    SSLCOMMERZ_STORE_PASSWORD: 'test_pass',
    SSLCOMMERZ_IS_SANDBOX: 'true',
    PAYMENT_CALLBACK_BASE_URL: '',
    BETTER_AUTH_URL: 'http://localhost:5001',
  });
  const first = captureInit();
  try {
    await initPaymentForOrder(ORDER);
    assert.equal(first.captured.body.get('success_url'), 'http://localhost:5001/api/payment/success');
  } finally {
    first.restoreFetch();
  }

  env.BETTER_AUTH_URL = '';
  env.PORT = 5099;
  const second = captureInit();
  try {
    await initPaymentForOrder(ORDER);
    assert.equal(second.captured.body.get('success_url'), 'http://localhost:5099/api/payment/success');
  } finally {
    second.restoreFetch();
    restoreEnv();
  }
});

test('payment init: production with sandbox disabled uses the live endpoint', async () => {
  const restoreEnv = mockEnv({
    NODE_ENV: 'production',
    SSLCOMMERZ_STORE_ID: 'live_store',
    SSLCOMMERZ_STORE_PASSWORD: 'live_pass',
    SSLCOMMERZ_IS_SANDBOX: 'false',
    PAYMENT_CALLBACK_BASE_URL: 'https://api.example.com',
    BETTER_AUTH_URL: 'https://api.example.com',
  });
  const { captured, restoreFetch } = captureInit('securepay.sslcommerz.com');
  try {
    await initPaymentForOrder(ORDER);
    assert.equal(new URL(captured.url).hostname, 'securepay.sslcommerz.com');
  } finally {
    restoreFetch();
    restoreEnv();
  }
});

test('payment init: gateway failure response rejects with 502 and the gateway reason', async () => {
  const restoreEnv = mockEnv({
    SSLCOMMERZ_STORE_ID: 'test_store',
    SSLCOMMERZ_STORE_PASSWORD: 'test_pass',
    SSLCOMMERZ_IS_SANDBOX: 'true',
  });
  const restoreFetch = mockFetch(async () => ({
    ok: true,
    status: 200,
    async json() {
      return { status: 'FAILED', failedreason: 'Invalid store credentials' };
    },
  }));
  try {
    await assert.rejects(
      () => initPaymentForOrder(ORDER),
      (error) => error?.statusCode === 502 && /Invalid store credentials/.test(error.message),
    );
  } finally {
    restoreFetch();
    restoreEnv();
  }
});

test('payment init: non-2xx gateway response rejects with 502', async () => {
  const restoreEnv = mockEnv({
    SSLCOMMERZ_STORE_ID: 'test_store',
    SSLCOMMERZ_STORE_PASSWORD: 'test_pass',
    SSLCOMMERZ_IS_SANDBOX: 'true',
  });
  const restoreFetch = mockFetch(async () => ({
    ok: false,
    status: 500,
    async json() {
      return {};
    },
  }));
  try {
    await assert.rejects(
      () => initPaymentForOrder(ORDER),
      (error) => error?.statusCode === 502,
    );
  } finally {
    restoreFetch();
    restoreEnv();
  }
});
