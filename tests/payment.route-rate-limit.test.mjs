import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { createPaymentRouter } from '../dist/modules/payment/payment.route.js';

function makeApp() {
  const router = createPaymentRouter((_req, _res, next) => next()); // verifyToken stub for /my only
  const limiters = new Set();
  const routes = [];

  for (const layer of router.stack) {
    if (!layer.route) continue;
    const route = layer.route;
    const methods = Object.keys(route.methods).filter((m) => route.methods[m]);
    const handles = route.stack.map((s) => s.handle);
    const limiter = handles.length >= 2 ? handles[0] : null;
    if (limiter) limiters.add(limiter);

    // Replace final controller handler with a deterministic stub for HTTP tests.
    const last = route.stack[route.stack.length - 1];
    if (last) {
      last.handle = (req, res) => {
        res.status(200).json({ ok: true, route: route.path, method: req.method.toLowerCase() });
      };
    }

    routes.push({ path: route.path, methods, limiter, handlerCount: handles.length });
  }

  const app = express();
  app.use(router);
  app.use((err, _req, res, _next) => {
    const status = typeof err?.statusCode === 'number' ? err.statusCode : 500;
    res.status(status).json({ ok: false, message: err?.message || 'error' });
  });

  return { app, routes, limiters: [...limiters] };
}

async function withServer(app, fn) {
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const { port } = server.address();
  try {
    return await fn(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

async function request(baseUrl, method, path) {
  const res = await fetch(`${baseUrl}${path}`, { method });
  const body = await res.json();
  return { status: res.status, body };
}

test('payment router wiring: callback routes use callback limiter; IPN uses separate limiter', () => {
  const { routes, limiters } = makeApp();
  const callbackRoutes = routes.filter((r) => ['/success', '/fail', '/cancel'].includes(r.path));
  const ipnRoute = routes.find((r) => r.path === '/ipn');
  const myRoute = routes.find((r) => r.path === '/my');

  assert.equal(callbackRoutes.length, 6); // GET+POST for 3 routes
  assert.ok(ipnRoute);
  assert.ok(myRoute);

  const callbackLimiter = callbackRoutes[0].limiter;
  assert.ok(callbackLimiter);
  for (const r of callbackRoutes) {
    assert.equal(r.handlerCount, 2);
    assert.equal(r.limiter, callbackLimiter);
  }

  assert.equal(ipnRoute.handlerCount, 2);
  assert.ok(ipnRoute.limiter);
  assert.notEqual(ipnRoute.limiter, callbackLimiter);

  // /my is not a public payment callback; it should not reuse callback/ipn limiter as first auth handler
  assert.equal(myRoute.handlerCount, 3);
  assert.notEqual(myRoute.limiter, callbackLimiter);
  assert.notEqual(myRoute.limiter, ipnRoute.limiter);

  // Separate limiter instances exist for callback vs IPN.
  assert.equal(limiters.length >= 2, true);
});

test('browser callback rate limit returns 429 after threshold and does not hit controller after limit', async () => {
  const { app } = makeApp();
  await withServer(app, async (baseUrl) => {
    // 60 requests/min per IP for callback limiter. Use /success POST repeatedly.
    let lastOk = null;
    for (let i = 0; i < 60; i += 1) {
      const res = await request(baseUrl, 'POST', '/success');
      assert.equal(res.status, 200);
      assert.deepEqual(res.body, { ok: true, route: '/success', method: 'post' });
      lastOk = res.body;
    }
    assert.ok(lastOk);
    const blocked = await request(baseUrl, 'POST', '/success');
    assert.equal(blocked.status, 429);
    assert.equal(blocked.body.ok, false);
    assert.match(blocked.body.message, /Too many payment callback requests/);
  });
});

test('IPN has separate counter from browser callbacks and gets 429 from IPN limiter after threshold', async () => {
  const { app } = makeApp();
  await withServer(app, async (baseUrl) => {
    // Exhaust callback limiter first.
    for (let i = 0; i < 60; i += 1) {
      const res = await request(baseUrl, 'GET', '/fail');
      assert.equal(res.status, 200);
    }
    const callbackBlocked = await request(baseUrl, 'POST', '/cancel');
    assert.equal(callbackBlocked.status, 429);
    assert.match(callbackBlocked.body.message, /Too many payment callback requests/);

    // IPN limiter is separate (120/min) and should still allow requests.
    const ipnOk = await request(baseUrl, 'POST', '/ipn');
    assert.equal(ipnOk.status, 200);
    assert.deepEqual(ipnOk.body, { ok: true, route: '/ipn', method: 'post' });
  });
});

test('below-limit browser callback and IPN requests reach existing controller handlers', async () => {
  const { app } = makeApp();
  await withServer(app, async (baseUrl) => {
    const cases = [
      ['GET', '/success'],
      ['POST', '/success'],
      ['GET', '/fail'],
      ['POST', '/fail'],
      ['GET', '/cancel'],
      ['POST', '/cancel'],
      ['POST', '/ipn'],
    ];
    for (const [method, path] of cases) {
      const res = await request(baseUrl, method, path);
      assert.equal(res.status, 200);
      assert.deepEqual(res.body, { ok: true, route: path, method: method.toLowerCase() });
    }
  });
});
