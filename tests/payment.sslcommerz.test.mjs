import test from 'node:test';
import assert from 'node:assert/strict';
import {
  amountsMatch,
  isRetryableGatewayError,
  isRiskyTransaction,
  isValidationSuccessful,
  normalizeAmount,
} from '../dist/modules/payment/sslcommerz.js';

test('normalizeAmount normalizes numbers/strings to 2dp', () => {
  assert.equal(normalizeAmount(100), '100.00');
  assert.equal(normalizeAmount('100'), '100.00');
  assert.equal(normalizeAmount('100.5'), '100.50');
  assert.equal(normalizeAmount('00100.500'), '100.50');
  assert.equal(normalizeAmount(''), null);
  assert.equal(normalizeAmount(undefined), null);
  assert.equal(normalizeAmount('abc'), null);
});

test('amountsMatch detects valid and mismatched amounts', () => {
  assert.equal(amountsMatch(500, '500.00'), true);
  assert.equal(amountsMatch(500, 500), true);
  assert.equal(amountsMatch(500, '500.01'), false);
  assert.equal(amountsMatch(500, '499.99'), false);
  assert.equal(amountsMatch(500, undefined), false);
});

test('isValidationSuccessful accepts VALID/VALIDATED only', () => {
  assert.equal(isValidationSuccessful({ status: 'VALID' }), true);
  assert.equal(isValidationSuccessful({ status: 'VALIDATED' }), true);
  assert.equal(isValidationSuccessful({ status: 'FAILED' }), false);
  assert.equal(isValidationSuccessful({ status: 'CANCELLED' }), false);
  assert.equal(isValidationSuccessful({ status: 'INVALID_TRANSACTION' }), false);
  assert.equal(isValidationSuccessful(null), false);
});

test('isRiskyTransaction flags risk_level 1', () => {
  assert.equal(isRiskyTransaction({ risk_level: '1' }), true);
  assert.equal(isRiskyTransaction({ risk_level: 1 }), true);
  assert.equal(isRiskyTransaction({ risk_level: '0' }), false);
  assert.equal(isRiskyTransaction({}), false);
});


test('isRetryableGatewayError detects retryable gateway errors', () => {
  const e = Object.assign(new Error('timeout'), { retryable: true, statusCode: 504 });
  assert.equal(isRetryableGatewayError(e), true);
  assert.equal(isRetryableGatewayError(Object.assign(new Error('bad'), { retryable: false })), false);
  assert.equal(isRetryableGatewayError(new Error('plain')), false);
  assert.equal(isRetryableGatewayError(null), false);
});
