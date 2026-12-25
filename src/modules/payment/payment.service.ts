import { env } from '../../config/env';
import {
  BATCH_STATUSES,
  ORDER_STATUSES,
  PAYMENT_RECORD_STATUSES,
  PAYMENT_STATUSES,
} from '../../config/constants';
import { BatchModel } from '../batch/batch.model';
import { OrderModel, type OrderDocument } from '../order/order.model';
import { PaymentModel, type PaymentDocument } from './payment.model';
import {
  amountsMatch,
  initSSLCommerzSession,
  isRetryableGatewayError,
  isRiskyTransaction,
  isValidationSuccessful,
  validateSSLCommerzTransaction,
  type SSLCommerzValidationResponse,
} from './sslcommerz';
import type { OrderResponse } from '../order/order.service';
import { parseObjectId } from '../../utils/objectId';
import { ApiError } from '../../utils/ApiError';

export interface PaymentInitResult {
  gatewayUrl: string;
  tranId: string;
}

export interface PaymentRecordResponse {
  id: string;
  orderId: string;
  batchId: string;
  tranId: string;
  valId: string;
  amount: number;
  currency: string;
  status: string;
  cardType: string;
  buyerEmail: string;
  operatorEmail: string;
  cropName: string;
  createdAt: string | null;
}

export interface CallbackResult {
  redirectUrl: string;
}

export interface SSLCommerzCallbackPayload {
  tran_id?: string;
  val_id?: string;
  status?: string;
  amount?: string | number;
  currency?: string;
  currency_type?: string;
  currency_amount?: string | number;
  card_type?: string;
  store_amount?: string | number;
  value_a?: string;
  value_b?: string;
  value_c?: string;
  value_d?: string;
  risk_level?: string | number;
  risk_title?: string;
}

function toPaymentResponse(payment: PaymentDocument): PaymentRecordResponse {
  return {
    id: String(payment._id),
    orderId: String(payment.orderId),
    batchId: String(payment.batchId),
    tranId: payment.tranId,
    valId: payment.valId,
    amount: payment.amount,
    currency: payment.currency,
    status: payment.status,
    cardType: payment.cardType,
    buyerEmail: payment.buyerEmail,
    operatorEmail: payment.operatorEmail,
    cropName: payment.cropName,
    createdAt: payment.createdAt ? payment.createdAt.toISOString() : null,
  };
}

function successRedirect(tranId: string): string {
  return `${env.CLIENT_URL}/payment/success?tranId=${encodeURIComponent(tranId)}`;
}

function failRedirect(tranId?: string): string {
  const q = tranId ? `?tranId=${encodeURIComponent(tranId)}` : '';
  return `${env.CLIENT_URL}/payment/fail${q}`;
}

function cancelRedirect(tranId?: string): string {
  const q = tranId ? `?tranId=${encodeURIComponent(tranId)}` : '';
  return `${env.CLIENT_URL}/payment/cancel${q}`;
}

function pendingRedirect(tranId?: string): string {
  const q = tranId ? `?tranId=${encodeURIComponent(tranId)}` : '';
  return `${env.CLIENT_URL}/payment/pending${q}`;
}

function getCallbackBaseUrl(): string {
  const configured = env.PAYMENT_CALLBACK_BASE_URL.trim();
  const base = configured || env.BETTER_AUTH_URL || `http://localhost:${env.PORT}`;
  return base.replace(/\/+$/, '');
}

function readString(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return '';
}

function parseCallbackPayload(payload: unknown): SSLCommerzCallbackPayload {
  const record = (payload && typeof payload === 'object' ? payload : {}) as Record<string, unknown>;
  return {
    tran_id: readString(record.tran_id),
    val_id: readString(record.val_id),
    status: readString(record.status),
    amount: readString(record.amount) || undefined,
    currency: readString(record.currency),
    currency_type: readString(record.currency_type),
    currency_amount: readString(record.currency_amount) || undefined,
    card_type: readString(record.card_type),
    store_amount: readString(record.store_amount) || undefined,
    value_a: readString(record.value_a),
    value_b: readString(record.value_b),
    value_c: readString(record.value_c),
    value_d: readString(record.value_d),
    risk_level: readString(record.risk_level) || undefined,
    risk_title: readString(record.risk_title),
  };
}

// Safe redirect target for handled browser-callback errors (never leaks details).
export function callbackErrorRedirect(payload: unknown): string {
  const parsed = parseCallbackPayload(payload);
  return pendingRedirect(readString(parsed.tran_id) || undefined);
}

function isFinalizedSuccess(order: OrderDocument): boolean {
  if (order.paymentStatus === PAYMENT_STATUSES.refunded) {
    return true;
  }
  if (order.paymentStatus === PAYMENT_STATUSES.refundPending && order.status === ORDER_STATUSES.cancelled) {
    return true;
  }
  if (order.paymentStatus !== PAYMENT_STATUSES.paid) {
    return false;
  }
  // A paid order is not finalized while its inventory reservation is unresolved.
  if (getStockReservationState(order) === 'pending') {
    return false;
  }
  return (
    order.status === ORDER_STATUSES.confirmed ||
    order.status === ORDER_STATUSES.dispatched ||
    order.status === ORDER_STATUSES.delivered
  );
}

function isFulfillmentStatus(status: string): boolean {
  return (
    status === ORDER_STATUSES.confirmed ||
    status === ORDER_STATUSES.dispatched ||
    status === ORDER_STATUSES.delivered
  );
}

async function markOrderFailed(order: OrderDocument): Promise<number> {
  const result = await OrderModel.updateOne(
    { _id: order._id, paymentStatus: { $nin: [PAYMENT_STATUSES.paid, PAYMENT_STATUSES.refundPending, PAYMENT_STATUSES.refunded] } },
    { $set: { status: ORDER_STATUSES.failed, paymentStatus: PAYMENT_STATUSES.unpaid } },
  );
  return result.modifiedCount;
}

async function upsertValidPayment(order: OrderDocument, validation: SSLCommerzValidationResponse): Promise<void> {
  const valId = readString(validation.val_id);
  const cardType = readString(validation.card_type) || 'SSLCommerz';

  await PaymentModel.updateOne(
    { tranId: order.tranId, status: PAYMENT_RECORD_STATUSES.valid },
    {
      $set: {
        orderId: order._id,
        batchId: order.batchId,
        tranId: order.tranId,
        valId,
        amount: order.totalAmount,
        currency: (readString(validation.currency) || 'BDT').toUpperCase(),
        cardType,
        status: PAYMENT_RECORD_STATUSES.valid,
        buyerEmail: order.buyerEmail,
        operatorEmail: order.operatorEmail,
        cropName: order.cropName,
      },
    },
    { upsert: true },
  );
}

async function ensureFailedOrCancelledRecord(
  order: OrderDocument,
  status: 'FAILED' | 'CANCELLED',
  valId: string,
): Promise<void> {
  const existing: PaymentDocument | null = await PaymentModel.findOne({ orderId: order._id, status });
  if (existing) return;

  await PaymentModel.create({
    orderId: order._id,
    batchId: order.batchId,
    tranId: order.tranId,
    valId,
    amount: order.totalAmount,
    currency: 'BDT',
    cardType: 'SSLCommerz',
    status,
    buyerEmail: order.buyerEmail,
    operatorEmail: order.operatorEmail,
    cropName: order.cropName,
  });
}

type StockReservationState = 'pending' | 'reserved' | 'released';

function getStockReservationState(order: OrderDocument): StockReservationState | undefined {
  // stockReservationState is an explicit, validated schema field; normalize unknown values.
  const value = order.stockReservationState;
  return value === 'pending' || value === 'reserved' || value === 'released' ? value : undefined;
}

async function markStockReservationState(orderId: OrderDocument['_id'], state: StockReservationState): Promise<void> {
  await OrderModel.updateOne({ _id: orderId }, { $set: { stockReservationState: state } });
}

async function findReservedBatch(order: OrderDocument): Promise<{ status?: string } | null> {
  const batch = (await BatchModel.findOne({
    _id: order.batchId,
    reservedOrderIds: order._id,
  }).select({ _id: 1, status: 1 })) as { status?: string } | null;
  return batch;
}

async function isStockReservedForOrder(order: OrderDocument): Promise<boolean> {
  return Boolean(await findReservedBatch(order));
}

// Order status follows the authoritative batch lifecycle after a late payment.
// Payment status is a separate concept and is never changed here. Only forward
// transitions are applied, so retries/duplicates are no-ops.
async function applyBatchStatusToOrder(order: OrderDocument, batchStatus?: string): Promise<void> {
  if (batchStatus === BATCH_STATUSES.dispatched) {
    await OrderModel.updateOne(
      { _id: order._id, status: ORDER_STATUSES.confirmed },
      { $set: { status: ORDER_STATUSES.dispatched } },
    );
  } else if (batchStatus === BATCH_STATUSES.delivered) {
    await OrderModel.updateOne(
      { _id: order._id, status: { $in: [ORDER_STATUSES.confirmed, ORDER_STATUSES.dispatched] } },
      { $set: { status: ORDER_STATUSES.delivered } },
    );
  }
}

// Idempotently aligns the order marker with the batch's reservation marker.
// Repairs a 'pending' marker and also repairs a 'released' marker that contradicts
// the batch (e.g. batch cancellation raced with a completed decrement).
async function reconcileReservationMarker(order: OrderDocument): Promise<void> {
  const state = getStockReservationState(order);
  if (state !== 'pending' && state !== 'released') return;

  const reserved = await isStockReservedForOrder(order);
  if (reserved) {
    await OrderModel.updateOne(
      { _id: order._id, stockReservationState: state },
      { $set: { stockReservationState: 'reserved' } },
    );
    return;
  }
  if (!reserved && state === 'pending') {
    await OrderModel.updateOne(
      { _id: order._id, stockReservationState: 'pending' },
      { $set: { stockReservationState: 'released' } },
    );
  }
}

// Retry-driven recovery for the claim-before-reservation crash window. Only orders whose
// payment was already verified/claimed are eligible; this can never finalize an unpaid order.
// Authorization: an unauthenticated callback may only drive recovery without a validated
// transaction when it carries the order id we embedded as value_a at session init.
async function recoverInterruptedReservation(
  order: OrderDocument,
  payload: SSLCommerzCallbackPayload,
): Promise<CallbackResult | null> {
  if (getStockReservationState(order) !== 'pending') return null;
  if (
    order.paymentStatus !== PAYMENT_STATUSES.paid &&
    order.paymentStatus !== PAYMENT_STATUSES.refundPending
  ) {
    return null;
  }

  const valueA = readString(payload.value_a);
  const isBoundByValueA = valueA !== '' && valueA === String(order._id);
  // Terminal refund states only reconcile metadata; there is no payment outcome left to change.
  const isTerminalReconciliation =
    order.paymentStatus === PAYMENT_STATUSES.refundPending &&
    order.status === ORDER_STATUSES.cancelled;

  if (!isBoundByValueA && !isTerminalReconciliation) {
    if (valueA) {
      console.warn('[payment] Ignoring recovery request with a mismatched order reference.', {
        tranId: order.tranId,
      });
    }
    return null;
  }

  return finalizeValidPayment(order);
}

export async function reserveInventoryForOrder(order: OrderDocument): Promise<CallbackResult> {
  // Idempotent decrement: only succeeds once per orderId because reservedOrderIds must not already contain it.
  // A dispatched/delivered batch still owes stock to an already-paid order; only a cancelled batch blocks it.
  const decremented = (await BatchModel.findOneAndUpdate(
    {
      _id: order.batchId,
      status: { $ne: BATCH_STATUSES.cancelled },
      availableKg: { $gte: order.quantityKg },
      reservedOrderIds: { $ne: order._id },
    },
    {
      $inc: { availableKg: -order.quantityKg },
      $addToSet: { reservedOrderIds: order._id },
    },
    { new: true },
  )) as unknown;

  if (decremented) {
    await markStockReservationState(order._id, 'reserved');
    await applyBatchStatusToOrder(order, (decremented as { status?: string }).status);
    const finalized: OrderDocument | null = await OrderModel.findById(order._id);
    return { redirectUrl: successRedirect((finalized ?? order).tranId) };
  }

  // Distinguish "already reserved" (crash after decrement, before marker) from insufficient stock.
  const reservedBatch = await findReservedBatch(order);
  if (reservedBatch) {
    await markStockReservationState(order._id, 'reserved');
    await applyBatchStatusToOrder(order, reservedBatch.status);
    const finalized: OrderDocument | null = await OrderModel.findById(order._id);
    return { redirectUrl: successRedirect((finalized ?? order).tranId) };
  }

  // Insufficient stock / batch not open: never leave the payment in a paid+unreserved state.
  // Enter the explicit refund/reconciliation path instead.
  const movedToRefund = await OrderModel.updateOne(
    {
      _id: order._id,
      paymentStatus: PAYMENT_STATUSES.paid,
      status: { $in: [ORDER_STATUSES.confirmed, ORDER_STATUSES.dispatched, ORDER_STATUSES.delivered] },
    },
    {
      $set: {
        status: ORDER_STATUSES.cancelled,
        paymentStatus: PAYMENT_STATUSES.refundPending,
        stockReservationState: 'released',
      },
    },
  );
  if (movedToRefund.modifiedCount === 0) {
    // Another handler (e.g. batch cancellation) may already have moved the order.
    // Re-check the authoritative batch marker before releasing, so a concurrent
    // successful reservation is never blindly overwritten with 'released'.
    const heldByBatch = await isStockReservedForOrder(order);
    await OrderModel.updateOne(
      { _id: order._id, stockReservationState: 'pending' },
      { $set: { stockReservationState: heldByBatch ? 'reserved' : 'released' } },
    );
  }
  const finalized: OrderDocument | null = await OrderModel.findById(order._id);
  return { redirectUrl: successRedirect((finalized ?? order).tranId) };
}

async function resolvePaidPendingReservation(order: OrderDocument): Promise<CallbackResult | null> {
  if (
    getStockReservationState(order) !== 'pending' ||
    order.paymentStatus !== PAYMENT_STATUSES.paid
  ) {
    return null;
  }

  // Confirmed/dispatched/delivered all still owe the reserved stock. Cancelled orders are
  // handled by the cancellation/reconciliation branch of finalizeValidPayment.
  if (isFulfillmentStatus(order.status)) {
    return reserveInventoryForOrder(order);
  }

  return null;
}

async function moveCancelledOrderToRefundPending(order: OrderDocument): Promise<void> {
  await OrderModel.updateOne(
    {
      _id: order._id,
      status: ORDER_STATUSES.cancelled,
      paymentStatus: { $in: [PAYMENT_STATUSES.unpaid, PAYMENT_STATUSES.paid] },
    },
    { $set: { paymentStatus: PAYMENT_STATUSES.refundPending } },
  );
}

export async function finalizeValidPayment(order: OrderDocument): Promise<CallbackResult> {
  const fresh: OrderDocument | null = await OrderModel.findById(order._id);
  if (!fresh) return { redirectUrl: pendingRedirect(order.tranId) };

  // Recovery: a paid order whose reservation was interrupted is never reported as success
  // until the reservation is confirmed or reconciled.
  const recovered = await resolvePaidPendingReservation(fresh);
  if (recovered) return recovered;

  // Orders that can no longer be sold must not stay paid/unpaid while a payment was captured.
  // Reconcile the marker first so a cancellation/race cannot leave it contradicting the batch.
  if (fresh.status === ORDER_STATUSES.cancelled) {
    await reconcileReservationMarker(fresh);
    await moveCancelledOrderToRefundPending(fresh);
    return { redirectUrl: successRedirect(fresh.tranId) };
  }

  // Legacy orders (no reservation marker) keep existing finalized behavior; do not auto-reserve.
  if (isFinalizedSuccess(fresh) && getStockReservationState(fresh) !== 'pending') {
    return { redirectUrl: successRedirect(fresh.tranId) };
  }

  // Only eligible unpaid orders can be finalized/recovered. Never overwrite paid/refund_pending.
  const isEligibleForFinalization =
    fresh.paymentStatus === PAYMENT_STATUSES.unpaid &&
    (fresh.status === ORDER_STATUSES.pending || fresh.status === ORDER_STATUSES.failed);
  if (!isEligibleForFinalization) {
    return { redirectUrl: pendingRedirect(fresh.tranId) };
  }

  // Atomically claim the order for finalization so only one concurrent callback
  // can reserve inventory. Mark reservation as pending in the same claim.
  const claimed = (await OrderModel.findOneAndUpdate(
    {
      _id: fresh._id,
      paymentStatus: PAYMENT_STATUSES.unpaid,
      status: { $in: [ORDER_STATUSES.pending, ORDER_STATUSES.failed] },
    },
    {
      $set: {
        status: ORDER_STATUSES.confirmed,
        paymentStatus: PAYMENT_STATUSES.paid,
        stockReservationState: 'pending',
      },
    },
    { new: true },
  )) as unknown as OrderDocument | null;

  if (!claimed) {
    const current: OrderDocument | null = await OrderModel.findById(order._id);
    if (!current) return { redirectUrl: pendingRedirect(fresh.tranId) };

    const recoveredCurrent = await resolvePaidPendingReservation(current);
    if (recoveredCurrent) return recoveredCurrent;

    if (current.status === ORDER_STATUSES.cancelled) {
      await reconcileReservationMarker(current);
      await moveCancelledOrderToRefundPending(current);
      return { redirectUrl: successRedirect(current.tranId) };
    }

    return { redirectUrl: pendingRedirect(current.tranId) };
  }

  return reserveInventoryForOrder(claimed);
}

function getOrderAmountForValidation(order: OrderDocument, validation: SSLCommerzValidationResponse): { expected: number; actual: string | number | undefined } {
  // Prefer currency_amount when BDT transaction was initiated in BDT; fall back to amount.
  const currencyType = readString(validation.currency_type).toUpperCase();
  const actual = currencyType === 'BDT' && validation.currency_amount !== undefined
    ? validation.currency_amount
    : validation.amount;
  return { expected: order.totalAmount, actual };
}

// A validation result may only be applied to the order it actually belongs to.
// Binds both the transaction id and (when returned) the validation id.
function isValidationBoundToOrder(
  order: OrderDocument,
  validation: SSLCommerzValidationResponse,
  requestedValId: string,
): boolean {
  const validationTranId = readString(validation.tran_id);
  if (!validationTranId || validationTranId !== order.tranId) return false;
  const returnedValId = readString(validation.val_id);
  return !returnedValId || returnedValId === requestedValId;
}

function logUnboundValidation(order: OrderDocument): void {
  console.warn('[payment] Ignoring validation result that does not belong to this order.', {
    tranId: order.tranId,
  });
}

async function resolveValidOrderFromCallback(
  payload: SSLCommerzCallbackPayload,
  options: { validation?: SSLCommerzValidationResponse } = {},
): Promise<{ order: OrderDocument; validation: SSLCommerzValidationResponse } | { redirectUrl: string }> {
  const tranId = readString(payload.tran_id);
  const valId = readString(payload.val_id);

  if (!tranId || !valId) {
    return { redirectUrl: pendingRedirect(tranId || undefined) };
  }

  const order: OrderDocument | null = await OrderModel.findOne({ tranId });
  if (!order) {
    return { redirectUrl: failRedirect(tranId) };
  }

  // Retry-driven recovery of the claim-before-reservation crash window.
  const recovered = await recoverInterruptedReservation(order, payload);
  if (recovered) return recovered;

  if (isFinalizedSuccess(order)) {
    return { redirectUrl: successRedirect(order.tranId) };
  }

  // Reuse an already-obtained validation result for this request; never call the
  // gateway twice for the same callback/IPN.
  const validation = options.validation ?? (await validateSSLCommerzTransaction(valId));
  if (!isValidationSuccessful(validation)) {
    const status = readString(validation.status).toUpperCase();
    const isDefinitiveNegative = ['FAILED', 'CANCELLED', 'EXPIRED', 'INVALID_TRANSACTION'].includes(status);
    if (isDefinitiveNegative) {
      if (!isValidationBoundToOrder(order, validation, valId)) {
        logUnboundValidation(order);
        return { redirectUrl: pendingRedirect(order.tranId) };
      }
      const modified = await markOrderFailed(order);
      if (modified > 0) {
        await ensureFailedOrCancelledRecord(
          order,
          status === 'CANCELLED' ? PAYMENT_RECORD_STATUSES.cancelled : PAYMENT_RECORD_STATUSES.failed,
          valId,
        );
      }
      return { redirectUrl: failRedirect(order.tranId) };
    }
    // Unknown/non-definitive status: do not mutate order state.
    return { redirectUrl: pendingRedirect(order.tranId) };
  }

  if (!isValidationBoundToOrder(order, validation, valId)) {
    logUnboundValidation(order);
    return { redirectUrl: pendingRedirect(order.tranId) };
  }

  // Risky transactions are classified before hard-mismatch handling: they are never
  // represented as successful and never mark the order paid or reserve stock.
  if (isRiskyTransaction(validation)) {
    // Durable review record built only from the gateway-verified response.
    await OrderModel.updateOne(
      { _id: order._id, paymentReview: { $exists: false } },
      {
        $set: {
          paymentReview: {
            status: 'pending',
            tranId: order.tranId,
            valId,
            amount: order.totalAmount,
            currency: 'BDT',
            riskLevel: readString(validation.risk_level),
            riskTitle: readString(validation.risk_title),
            recordedAt: new Date(),
          },
        },
      },
    );
    console.warn('[payment] SSLCommerz transaction flagged as risky; order kept pending for review.', {
      tranId: order.tranId,
      riskLevel: String(validation.risk_level ?? ''),
      riskTitle: readString(validation.risk_title),
    });
    return { redirectUrl: pendingRedirect(order.tranId) };
  }

  const currency = readString(validation.currency).toUpperCase();
  if (currency && currency !== 'BDT') {
    const modified = await markOrderFailed(order);
    if (modified > 0) {
      await ensureFailedOrCancelledRecord(order, PAYMENT_RECORD_STATUSES.failed, valId);
    }
    return { redirectUrl: failRedirect(order.tranId) };
  }

  const { expected, actual } = getOrderAmountForValidation(order, validation);
  if (!amountsMatch(expected, actual)) {
    const modified = await markOrderFailed(order);
    if (modified > 0) {
      await ensureFailedOrCancelledRecord(order, PAYMENT_RECORD_STATUSES.failed, valId);
    }
    return { redirectUrl: failRedirect(order.tranId) };
  }

  return { order, validation };
}

export async function initPaymentForOrder(order: OrderResponse): Promise<PaymentInitResult> {
  const baseUrl = getCallbackBaseUrl();
  const session = await initSSLCommerzSession({
    tranId: order.tranId,
    totalAmount: order.totalAmount,
    currency: 'BDT',
    productName: order.cropName || order.batchTitle || 'KrishiHaat Order',
    productCategory: 'agriculture',
    productProfile: 'physical-goods',
    cusName: order.buyerName || 'Customer',
    cusEmail: order.buyerEmail,
    cusPhone: order.buyerPhone || '01700000000',
    cusAddress: order.deliveryAddress || order.deliveryDistrict || 'Bangladesh',
    cusCity: order.deliveryDistrict || 'Dhaka',
    cusPostcode: '0000',
    cusCountry: 'Bangladesh',
    successUrl: `${baseUrl}/api/payment/success`,
    failUrl: `${baseUrl}/api/payment/fail`,
    cancelUrl: `${baseUrl}/api/payment/cancel`,
    ipnUrl: `${baseUrl}/api/payment/ipn`,
    valueA: order.id,
  });

  return { gatewayUrl: session.gatewayUrl, tranId: order.tranId };
}

export async function handlePaymentSuccess(payload: unknown): Promise<CallbackResult> {
  const parsed = parseCallbackPayload(payload);
  const tranId = readString(parsed.tran_id);

  try {
    const resolved = await resolveValidOrderFromCallback(parsed);
    if ('redirectUrl' in resolved) return resolved;

    try {
      await upsertValidPayment(resolved.order, resolved.validation);
    } catch (error: unknown) {
      const maybeCode = (error as { code?: unknown })?.code;
      if (maybeCode !== 11000) throw error;
    }

    return finalizeValidPayment(resolved.order);
  } catch (error: unknown) {
    if (isRetryableGatewayError(error)) {
      // Indeterminate validation failure: do not mutate order state.
      return { redirectUrl: pendingRedirect(tranId || undefined) };
    }
    throw error;
  }
}

export async function handlePaymentFail(payload: unknown): Promise<CallbackResult> {
  const parsed = parseCallbackPayload(payload);
  const tranId = readString(parsed.tran_id);
  const valId = readString(parsed.val_id);

  if (!tranId) return { redirectUrl: pendingRedirect() };

  const order: OrderDocument | null = await OrderModel.findOne({ tranId });
  if (!order) return { redirectUrl: failRedirect(tranId) };

  const recovered = await recoverInterruptedReservation(order, parsed);
  if (recovered) return recovered;

  if (isFinalizedSuccess(order)) return { redirectUrl: successRedirect(order.tranId) };

  // If a fail callback is posted for a transaction that is actually VALID, do not lose it.
  if (valId) {
    try {
      const validation = await validateSSLCommerzTransaction(valId);
      if (isValidationSuccessful(validation)) {
        const resolved = await resolveValidOrderFromCallback(parsed, { validation });
        if ('redirectUrl' in resolved) return resolved;
        try {
          await upsertValidPayment(resolved.order, resolved.validation);
        } catch (error: unknown) {
          const maybeCode = (error as { code?: unknown })?.code;
          if (maybeCode !== 11000) throw error;
        }
        return finalizeValidPayment(resolved.order);
      }

      const status = readString(validation.status).toUpperCase();
      const isDefinitiveNegative = ['FAILED', 'CANCELLED', 'EXPIRED', 'INVALID_TRANSACTION'].includes(status);
      if (!isDefinitiveNegative) {
        // Indeterminate/unknown validation response: do not mutate order state.
        return { redirectUrl: pendingRedirect(order.tranId) };
      }
      if (!isValidationBoundToOrder(order, validation, valId)) {
        logUnboundValidation(order);
        return { redirectUrl: pendingRedirect(order.tranId) };
      }
    } catch (error: unknown) {
      if (isRetryableGatewayError(error)) {
        // Indeterminate validation failure: do not mutate order state.
        return { redirectUrl: pendingRedirect(order.tranId) };
      }
      throw error;
    }
  } else {
    // No val_id means no definitive server validation result; do not mutate order state.
    return { redirectUrl: pendingRedirect(order.tranId) };
  }

  const failedUpdate = await OrderModel.updateOne(
    { _id: order._id, paymentStatus: { $nin: [PAYMENT_STATUSES.paid, PAYMENT_STATUSES.refundPending, PAYMENT_STATUSES.refunded] } },
    { $set: { status: ORDER_STATUSES.failed, paymentStatus: PAYMENT_STATUSES.unpaid } },
  );
  if (failedUpdate.modifiedCount > 0) {
    await ensureFailedOrCancelledRecord(order, PAYMENT_RECORD_STATUSES.failed, valId);
  }
  return { redirectUrl: failRedirect(order.tranId) };
}

export async function handlePaymentCancel(payload: unknown): Promise<CallbackResult> {
  const parsed = parseCallbackPayload(payload);
  const tranId = readString(parsed.tran_id);
  const valId = readString(parsed.val_id);

  if (!tranId) return { redirectUrl: pendingRedirect() };

  const order: OrderDocument | null = await OrderModel.findOne({ tranId });
  if (!order) return { redirectUrl: cancelRedirect(tranId) };

  const recovered = await recoverInterruptedReservation(order, parsed);
  if (recovered) return recovered;

  if (isFinalizedSuccess(order)) return { redirectUrl: successRedirect(order.tranId) };

  // If a cancel callback is posted for a transaction that is actually VALID, do not lose it.
  if (valId) {
    try {
      const validation = await validateSSLCommerzTransaction(valId);
      if (isValidationSuccessful(validation)) {
        const resolved = await resolveValidOrderFromCallback(parsed, { validation });
        if ('redirectUrl' in resolved) return resolved;
        try {
          await upsertValidPayment(resolved.order, resolved.validation);
        } catch (error: unknown) {
          const maybeCode = (error as { code?: unknown })?.code;
          if (maybeCode !== 11000) throw error;
        }
        return finalizeValidPayment(resolved.order);
      }

      const status = readString(validation.status).toUpperCase();
      const isDefinitiveNegative = ['FAILED', 'CANCELLED', 'EXPIRED', 'INVALID_TRANSACTION'].includes(status);
      if (!isDefinitiveNegative) {
        // Indeterminate/unknown validation response: do not mutate order state.
        return { redirectUrl: pendingRedirect(order.tranId) };
      }
      if (!isValidationBoundToOrder(order, validation, valId)) {
        logUnboundValidation(order);
        return { redirectUrl: pendingRedirect(order.tranId) };
      }
    } catch (error: unknown) {
      if (isRetryableGatewayError(error)) {
        // Indeterminate validation failure: do not mutate order state.
        return { redirectUrl: pendingRedirect(order.tranId) };
      }
      throw error;
    }
  } else {
    // No val_id means no definitive server validation result; do not mutate order state.
    return { redirectUrl: pendingRedirect(order.tranId) };
  }

  const cancelledUpdate = await OrderModel.updateOne(
    { _id: order._id, paymentStatus: { $nin: [PAYMENT_STATUSES.paid, PAYMENT_STATUSES.refundPending, PAYMENT_STATUSES.refunded] } },
    { $set: { status: ORDER_STATUSES.failed, paymentStatus: PAYMENT_STATUSES.unpaid } },
  );
  if (cancelledUpdate.modifiedCount > 0) {
    await ensureFailedOrCancelledRecord(order, PAYMENT_RECORD_STATUSES.cancelled, valId);
  }
  return { redirectUrl: cancelRedirect(order.tranId) };
}

export async function handlePaymentIpn(payload: unknown): Promise<{ ok: boolean; message: string }> {
  const parsed = parseCallbackPayload(payload);
  const tranId = readString(parsed.tran_id);
  const valId = readString(parsed.val_id);

  if (!tranId || !valId) {
    return { ok: false, message: 'Missing tran_id or val_id.' };
  }

  const order: OrderDocument | null = await OrderModel.findOne({ tranId });
  if (!order) {
    return { ok: false, message: 'Order not found.' };
  }

  const recovered = await recoverInterruptedReservation(order, parsed);
  if (recovered) {
    return { ok: true, message: 'IPN processed.' };
  }

  if (isFinalizedSuccess(order)) {
    return { ok: true, message: 'Already finalized.' };
  }

  const validation = await validateSSLCommerzTransaction(valId);
  if (!isValidationSuccessful(validation)) {
    const status = readString(validation.status).toUpperCase();
    const isDefinitiveNegative = ['FAILED', 'CANCELLED', 'EXPIRED', 'INVALID_TRANSACTION'].includes(status);
    if (isDefinitiveNegative) {
      if (!isValidationBoundToOrder(order, validation, valId)) {
        logUnboundValidation(order);
        return { ok: false, message: 'Payment validation does not match the order.' };
      }
      if (!isFinalizedSuccess(order)) {
        const modified = await markOrderFailed(order);
        if (modified > 0) {
          await ensureFailedOrCancelledRecord(
            order,
            status === 'CANCELLED' ? PAYMENT_RECORD_STATUSES.cancelled : PAYMENT_RECORD_STATUSES.failed,
            valId,
          );
        }
      }
      return { ok: true, message: 'IPN received.' };
    }

    const err = new Error('Payment validation status is not definitive.') as Error & { retryable?: boolean; statusCode?: number };
    err.retryable = true;
    err.statusCode = 503;
    throw err;
  }

  const resolved = await resolveValidOrderFromCallback(parsed, { validation });
  if ('redirectUrl' in resolved) {
    // Validation failed or risky/pending; response is already safe.
    return { ok: true, message: 'IPN processed.' };
  }

  try {
    await upsertValidPayment(resolved.order, resolved.validation);
  } catch (error: unknown) {
    const maybeCode = (error as { code?: unknown })?.code;
    if (maybeCode !== 11000) throw error;
  }
  await finalizeValidPayment(resolved.order);
  return { ok: true, message: 'IPN processed.' };
}

export type RefundStockDisposition = 'restored' | 'retained' | 'not_reserved';

export interface RefundCompletionResult {
  orderId: string;
  tranId: string;
  paymentStatus: string;
  amount: number;
  currency: string;
  reference: string;
  completedBy: string;
  completedAt: string;
  stockDisposition: RefundStockDisposition;
  stockRestoredKg: number;
}

export interface CompleteManualRefundInput {
  orderId: string;
  amount: number;
  reference: string;
  actorId: string;
}

interface StockReleaseOutcome {
  disposition: RefundStockDisposition;
  restoredKg: number;
}

// Idempotent stock release: the batch reservation itself is the guard, so the
// increment can happen at most once per order.
async function releaseStockForRefund(
  order: OrderDocument,
  reservationStateAtClaim: string,
): Promise<StockReleaseOutcome> {
  if (order.status === ORDER_STATUSES.dispatched || order.status === ORDER_STATUSES.delivered) {
    // Goods already left the farm: keep stock consumed, never restore availability.
    return { disposition: 'retained', restoredKg: 0 };
  }

  const released = await BatchModel.updateOne(
    { _id: order.batchId, reservedOrderIds: order._id },
    { $inc: { availableKg: order.quantityKg }, $pull: { reservedOrderIds: order._id } },
  );

  if (released.modifiedCount === 1) {
    return { disposition: 'restored', restoredKg: order.quantityKg };
  }

  const stillReserved = (await BatchModel.findOne({
    _id: order.batchId,
    reservedOrderIds: order._id,
  }).select({ _id: 1 })) as unknown;

  if (stillReserved) {
    throw new Error('Could not release the reserved stock for this refund.');
  }

  // The reservation is already gone. If it was reserved when this refund was first
  // claimed, a previous attempt must have released it before crashing.
  if (reservationStateAtClaim === 'reserved') {
    return { disposition: 'restored', restoredKg: order.quantityKg };
  }
  return { disposition: 'not_reserved', restoredKg: 0 };
}

interface RefundAuditSnapshot {
  status: string;
  amount: number;
  reference: string;
  completedBy: string;
  completedAt?: Date;
  reservationStateAtClaim: string;
}

function readRefundAudit(order: OrderDocument): RefundAuditSnapshot | undefined {
  return order.refund as unknown as RefundAuditSnapshot | undefined;
}

// Admin-only, manually audited full-refund completion. No money is moved here:
// the admin records an already-completed external refund with its reference.
//
// Recoverable state machine (standalone MongoDB has no guaranteed transactions):
//   claim (refund.status=processing, CAS) -> release stock (idempotent) -> complete (CAS)
// A retry with the same details resumes an interrupted claim; a completed refund
// is rejected. Stock can never be restored twice because the batch reservation
// is the guard.
export async function completeManualRefund(input: CompleteManualRefundInput): Promise<RefundCompletionResult> {
  const orderId = parseObjectId(input.orderId, 'order ID');
  const actorId = input.actorId.trim();
  if (!actorId) {
    throw ApiError.unauthorized('Authentication is required.');
  }
  const reference = input.reference.trim();
  if (!reference) {
    throw ApiError.badRequest('A refund reference is required.');
  }

  const order = await OrderModel.findById<OrderDocument | null>(orderId);
  if (!order) {
    throw ApiError.notFound('Order not found.');
  }
  const existingAudit = readRefundAudit(order);
  if (order.paymentStatus === PAYMENT_STATUSES.refunded || existingAudit?.status === 'completed') {
    throw ApiError.conflict('This refund has already been completed.');
  }
  if (order.paymentStatus !== PAYMENT_STATUSES.refundPending) {
    throw ApiError.conflict('Only orders pending a refund can be refunded.');
  }

  const paymentRecord = (await PaymentModel.findOne({
    orderId: order._id,
    status: PAYMENT_RECORD_STATUSES.valid,
  })) as unknown as PaymentDocument | null;
  if (!paymentRecord) {
    throw ApiError.conflict('No captured payment was found for this order.');
  }
  if (!amountsMatch(paymentRecord.amount, input.amount)) {
    throw ApiError.badRequest('Refund amount must match the captured payment amount.');
  }

  const reservationState = getStockReservationState(order) ?? 'none';

  // 1. Claim the refund for processing. The audit data is fixed at claim time so a
  //    retry after a crash resumes exactly the same refund.
  let working: OrderDocument | null = null;
  try {
    const claimed = (await OrderModel.findOneAndUpdate(
      {
        _id: order._id,
        paymentStatus: PAYMENT_STATUSES.refundPending,
        refund: { $exists: false },
      },
      {
        $set: {
          refund: {
            status: 'processing',
            amount: paymentRecord.amount,
            currency: 'BDT',
            reference,
            completedBy: actorId,
            startedAt: new Date(),
            reservationStateAtClaim: reservationState,
            stockDisposition: 'pending',
            stockRestoredKg: 0,
          },
        },
      },
      { new: true },
    )) as unknown as OrderDocument | null;
    working = claimed;
  } catch (error: unknown) {
    if ((error as { code?: unknown })?.code === 11000) {
      throw ApiError.conflict('This refund reference has already been used.');
    }
    throw error;
  }

  if (!working) {
    const current = await OrderModel.findById<OrderDocument | null>(order._id);
    if (!current) {
      throw ApiError.notFound('Order not found.');
    }
    const currentAudit = readRefundAudit(current);
    if (current.paymentStatus === PAYMENT_STATUSES.refunded || currentAudit?.status === 'completed') {
      throw ApiError.conflict('This refund has already been completed.');
    }
    if (!currentAudit || currentAudit.status !== 'processing') {
      throw ApiError.conflict('This refund has already been completed or is no longer pending.');
    }
    if (currentAudit.reference !== reference || !amountsMatch(currentAudit.amount, input.amount)) {
      throw ApiError.conflict('A refund is already in progress with different details.');
    }
    working = current; // resume an interrupted claim
  }

  const audit = readRefundAudit(working);
  if (!audit) {
    throw ApiError.conflict('This refund is not in a processable state.');
  }

  // 2. Release stock (idempotent and crash-recoverable).
  const stock = await releaseStockForRefund(working, audit.reservationStateAtClaim);

  // 3. Complete the audit with a CAS so only one request can finalize it.
  const completion: Record<string, unknown> = {
    paymentStatus: PAYMENT_STATUSES.refunded,
    'refund.status': 'completed',
    'refund.completedAt': new Date(),
    'refund.stockDisposition': stock.disposition,
    'refund.stockRestoredKg': stock.restoredKg,
  };
  if (stock.disposition !== 'retained') {
    completion.stockReservationState = 'released';
  }

  const finalized = (await OrderModel.findOneAndUpdate(
    {
      _id: working._id,
      'refund.status': 'processing',
      'refund.reference': audit.reference,
    },
    { $set: completion },
    { new: true },
  )) as unknown as OrderDocument | null;

  if (!finalized) {
    throw ApiError.conflict('This refund has already been completed or is no longer pending.');
  }

  const finalizedAudit = readRefundAudit(finalized);
  return {
    orderId: String(finalized._id),
    tranId: finalized.tranId,
    paymentStatus: finalized.paymentStatus,
    amount: audit.amount,
    currency: 'BDT',
    reference: audit.reference,
    completedBy: audit.completedBy,
    completedAt: (finalizedAudit?.completedAt ?? new Date()).toISOString(),
    stockDisposition: stock.disposition,
    stockRestoredKg: stock.restoredKg,
  };
}

export async function listMyPayments(user: { email?: string | null }): Promise<PaymentRecordResponse[]> {
  const email = typeof user.email === 'string' ? user.email.trim().toLowerCase() : '';
  if (!email) {
    return [];
  }

  const payments = await PaymentModel.find({ buyerEmail: email }).sort({ createdAt: -1 }).limit(200);
  return payments.map(toPaymentResponse);
}












