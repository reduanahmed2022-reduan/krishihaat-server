import test from 'node:test';
import assert from 'node:assert/strict';

import { createGracefulShutdown } from '../dist/utils/gracefulShutdown.js';

test('graceful shutdown closes the server, disconnects and exits with the given code', async () => {
  const calls = [];
  const shutdown = createGracefulShutdown({
    server: {
      close: (callback) => {
        calls.push('close');
        callback();
      },
    },
    disconnect: async () => {
      calls.push('disconnect');
    },
    exit: (code) => calls.push(`exit:${code}`),
    log: () => {},
  });

  await shutdown('SIGTERM');
  assert.deepEqual(calls, ['close', 'disconnect', 'exit:0']);
});

test('repeated shutdown signals reuse the in-flight shutdown', async () => {
  let closes = 0;
  const shutdown = createGracefulShutdown({
    server: {
      close: (callback) => {
        closes += 1;
        setTimeout(callback, 5);
      },
    },
    disconnect: async () => {},
    exit: () => {},
    log: () => {},
  });

  const first = shutdown('SIGTERM');
  const second = shutdown('SIGINT');
  assert.equal(first, second);
  await Promise.all([first, second]);
  assert.equal(closes, 1);
});

test('shutdown exits non-zero when closing the server fails', async () => {
  const exits = [];
  let disconnects = 0;
  const shutdown = createGracefulShutdown({
    server: { close: (callback) => callback(new Error('close failed')) },
    disconnect: async () => {
      disconnects += 1;
    },
    exit: (code) => exits.push(code),
    log: () => {},
  });

  await shutdown('SIGTERM');
  assert.deepEqual(exits, [1]);
  assert.equal(disconnects, 0);
});

test('shutdown times out and forces a non-zero exit', async () => {
  const exits = [];
  const shutdown = createGracefulShutdown({
    server: { close: () => {} },
    disconnect: async () => {},
    exit: (code) => exits.push(code),
    log: () => {},
    timeoutMs: 20,
  });

  await shutdown('SIGTERM');
  assert.deepEqual(exits, [1]);
});
