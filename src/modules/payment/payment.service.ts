import { env } from '../../config/env';
import {
  BATCH_STATUSES,
  ORDER_STATUSES,
  PAYMENT_RECORD_STATUSES,
  PAYMENT_STATUSES,
} from '../../config/constants';
import { ApiError } from '../../utils/ApiError';
import { BatchModel } from '../batch/batch.model';
import { OrderModel, type OrderDocument } from '../order/order.model';
import { PaymentModel, type PaymentDocument } from './payment.model';
import { amountsMatch, createCheckoutSession, isSessionPaid, retrieveCheckoutSession } from './stripe';
import type { OrderResponse } from '../order/order.service';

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

interface StripeCallbackPayload {
  tran_id?: string;
  session_id?: string;
}

function toPaymentResponse(payment: PaymentDocument | Record<string, unknown>): PaymentRecordResponse {
  const record = payment as unknown as {
    _id: unknown;
    orderId: unknown;
    batchId: unknown;
    tranId: string;
    valId?: string;
    amount: number;
    currency: string;
    status: string;
    cardType?: string;
    buyerEmail: string;
    operatorEmail: string;
    cropName: string;
    createdAt?: Date;
  };

  return {
    id: String(record._id),
    orderId: String(record.orderId),
    batchId: String(record.batchId),
    tranId: record.tranId,
    valId: record.valId ?? '',
    amount: record.amount,
    currency: record.currency,
    status: record.status,
    cardType: record.cardType ?? '',
    buyerEmail: record.buyerEmail,
    operatorEmail: record.operatorEmail,
    cropName: record.cropName,
    createdAt: record.createdAt ? new Date(record.createdAt).toISOString() : null,
  };
}

function clientBaseUrl(): string {
  return env.CLIENT_URL.replace(/\/+$/, '');
}

function buildClientRedirect(path: '/payment/success' | '/payment/fail' | '/payment/cancel', params: Record<string, string>): string {
  const url = new URL(`${clientBaseUrl()}${path}`);
  for (const [key, value] of Object.entries(params)) {
    if (value) url.searchParams.set(key, value);
  }
  return url.toString();
}

function readString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function isPaidOrder(order: OrderDocument): boolean {
  return (
    order.paymentStatus === PAYMENT_STATUSES.paid &&
    (order.status === ORDER_STATUSES.confirmed ||
      order.status === ORDER_STATUSES.dispatched ||
      order.status === ORDER_STATUSES.delivered)
  );
}

function isFinalizedSuccess(order: OrderDocument): boolean {
  return isPaidOrder(order) || (order.paymentStatus === PAYMENT_STATUSES.refundPending && order.status === ORDER_STATUSES.cancelled);
}

function successRedirectForOrder(order: OrderDocument): CallbackResult {
  if (order.paymentStatus === PAYMENT_STATUSES.refundPending) {
    return { redirectUrl: buildClientRedirect('/payment/success', { tranId: order.tranId, status: 'refund_pending' }) };
  }
  return { redirectUrl: buildClientRedirect('/payment/success', { tranId: order.tranId, status: 'success' }) };
}

function toMinorUnits(amount: number): number {
  return Math.round(amount * 100);
}

export async function initPaymentForOrder(order: OrderResponse): Promise<PaymentInitResult> {
  if (!env.STRIPE_SECRET_KEY) {
    throw ApiError.badRequest('Online payment is not configured yet. Please contact support or try again later.');
  }

  const serverBase = env.BETTER_AUTH_URL.replace(/\/+$/, '');
  const currency = 'BDT';

  const { url } = await createCheckoutSession({
    tranId: order.tranId,
    orderId: order.id,
    batchTitle: order.batchTitle,
    cropName: order.cropName,
    quantityKg: order.quantityKg,
    unitAmountMinor: toMinorUnits(order.totalAmount),
    currency,
    buyerEmail: order.buyerEmail,
    successUrl: `${serverBase}/api/payment/success?tran_id=${encodeURIComponent(order.tranId)}&session_id={CHECKOUT_SESSION_ID}`,
    cancelUrl: `${serverBase}/api/payment/cancel?tran_id=${encodeURIComponent(order.tranId)}&session_id={CHECKOUT_SESSION_ID}`,
  });

  return { gatewayUrl: url, tranId: order.tranId };
}

async function findOrderByTranId(tranId: string): Promise<OrderDocument | null> {
  if (!tranId) return null;
  return OrderModel.findOne({ tranId });
}

async function ensureFailedOrCancelledRecord(
  order: OrderDocument,
  status: typeof PAYMENT_RECORD_STATUSES.failed | typeof PAYMENT_RECORD_STATUSES.cancelled,
  valId: string,
): Promise<void> {
  const existing: PaymentDocument | null = await PaymentModel.findOne({ tranId: order.tranId, status });
  if (existing) return;

  await PaymentModel.create({
    orderId: order._id,
    batchId: order.batchId,
    tranId: order.tranId,
    valId,
    amount: order.totalAmount,
    currency: 'BDT',
    status,
    cardType: '',
    buyerEmail: order.buyerEmail,
    operatorEmail: order.operatorEmail,
    cropName: order.cropName,
  });
}

async function finalizeValidPayment(order: OrderDocument): Promise<CallbackResult> {
  const fresh: OrderDocument | null = await OrderModel.findById(order._id);
  if (!fresh) return successRedirectForOrder(order);
  if (isFinalizedSuccess(fresh)) return successRedirectForOrder(fresh);
  if (fresh.status !== ORDER_STATUSES.pending || fresh.paymentStatus !== PAYMENT_STATUSES.unpaid) {
    return successRedirectForOrder(fresh);
  }

  const decremented: unknown = await BatchModel.findOneAndUpdate(
    { _id: fresh.batchId, status: BATCH_STATUSES.open, availableKg: { $gte: fresh.quantityKg } },
    { $inc: { availableKg: -fresh.quantityKg } },
    { new: true },
  );

  if (decremented) {
    await OrderModel.updateOne(
      { _id: fresh._id, status: ORDER_STATUSES.pending, paymentStatus: PAYMENT_STATUSES.unpaid },
      { $set: { status: ORDER_STATUSES.confirmed, paymentStatus: PAYMENT_STATUSES.paid } },
    );
  } else {
    await OrderModel.updateOne(
      { _id: fresh._id, paymentStatus: { $ne: PAYMENT_STATUSES.paid } },
      { $set: { status: ORDER_STATUSES.cancelled, paymentStatus: PAYMENT_STATUSES.refundPending } },
    );
  }

  const finalized: OrderDocument | null = await OrderModel.findById(fresh._id);
  return successRedirectForOrder(finalized ?? fresh);
}

export async function handlePaymentSuccess(payload: StripeCallbackPayload): Promise<CallbackResult> {
  const tranId = readString(payload.tran_id);
  const sessionId = readString(payload.session_id);

  if (!tranId || !sessionId) {
    return { redirectUrl: buildClientRedirect('/payment/fail', { tranId, reason: 'invalid_callback' }) };
  }

  const order = await findOrderByTranId(tranId);
  if (!order) {
    return { redirectUrl: buildClientRedirect('/payment/fail', { tranId, reason: 'not_found' }) };
  }

  if (isFinalizedSuccess(order)) {
    return successRedirectForOrder(order);
  }

  let session;
  try {
    session = await retrieveCheckoutSession(sessionId);
  } catch {
    return { redirectUrl: buildClientRedirect('/payment/fail', { tranId: order.tranId, reason: 'verification_failed' }) };
  }

  const sessionTranId = readString(session.metadata?.tranId) || readString(session.client_reference_id);
  const currency = readString(session.currency).toUpperCase();
  const expectedMinor = toMinorUnits(order.totalAmount);
  const valid =
    sessionTranId === order.tranId &&
    currency === 'BDT' &&
    isSessionPaid(session) &&
    amountsMatch(expectedMinor, session.amount_total);

  if (!valid) {
    await ensureFailedOrCancelledRecord(order, PAYMENT_RECORD_STATUSES.failed, session.id || sessionId);
    if (!isPaidOrder(order)) {
      await OrderModel.updateOne(
        { _id: order._id, paymentStatus: { $ne: PAYMENT_STATUSES.paid } },
        { $set: { status: ORDER_STATUSES.failed, paymentStatus: PAYMENT_STATUSES.unpaid } },
      );
    }
    return { redirectUrl: buildClientRedirect('/payment/fail', { tranId: order.tranId, reason: 'invalid_payment' }) };
  }

  try {
    await PaymentModel.updateOne(
      { tranId: order.tranId, status: PAYMENT_RECORD_STATUSES.valid },
      {
        $setOnInsert: {
          orderId: order._id,
          batchId: order.batchId,
          tranId: order.tranId,
          valId: session.id,
          amount: order.totalAmount,
          currency: 'BDT',
          status: PAYMENT_RECORD_STATUSES.valid,
          cardType: readString(session.payment_method_types?.[0]) || 'stripe',
          buyerEmail: order.buyerEmail,
          operatorEmail: order.operatorEmail,
          cropName: order.cropName,
        },
      },
      { upsert: true },
    );
  } catch (error: unknown) {
    const code = (error as { code?: unknown })?.code;
    if (code !== 11000) throw error;
    // duplicate VALID record = idempotent race
  }

  return finalizeValidPayment(order);
}

export async function handlePaymentFail(payload: StripeCallbackPayload): Promise<CallbackResult> {
  const tranId = readString(payload.tran_id);
  const sessionId = readString(payload.session_id);
  if (!tranId) {
    return { redirectUrl: buildClientRedirect('/payment/fail', { reason: 'invalid_callback' }) };
  }

  const order = await findOrderByTranId(tranId);
  if (!order) {
    return { redirectUrl: buildClientRedirect('/payment/fail', { tranId, reason: 'not_found' }) };
  }

  if (isFinalizedSuccess(order)) return successRedirectForOrder(order);

  // If session is actually paid, treat as success (idempotent).
  if (sessionId) {
    try {
      const session = await retrieveCheckoutSession(sessionId);
      const sessionTranId = readString(session.metadata?.tranId) || readString(session.client_reference_id);
      if (sessionTranId === order.tranId && isSessionPaid(session) && amountsMatch(toMinorUnits(order.totalAmount), session.amount_total)) {
        return handlePaymentSuccess({ tran_id: tranId, session_id: sessionId });
      }
    } catch {
      // inconclusive
    }
  }

  await ensureFailedOrCancelledRecord(order, PAYMENT_RECORD_STATUSES.failed, sessionId);
  await OrderModel.updateOne(
    { _id: order._id, paymentStatus: { $ne: PAYMENT_STATUSES.paid } },
    { $set: { status: ORDER_STATUSES.failed, paymentStatus: PAYMENT_STATUSES.unpaid } },
  );
  return { redirectUrl: buildClientRedirect('/payment/fail', { tranId: order.tranId }) };
}

export async function handlePaymentCancel(payload: StripeCallbackPayload): Promise<CallbackResult> {
  const tranId = readString(payload.tran_id);
  const sessionId = readString(payload.session_id);
  if (!tranId) {
    return { redirectUrl: buildClientRedirect('/payment/cancel', { reason: 'invalid_callback' }) };
  }

  const order = await findOrderByTranId(tranId);
  if (!order) {
    return { redirectUrl: buildClientRedirect('/payment/cancel', { tranId, reason: 'not_found' }) };
  }

  if (isFinalizedSuccess(order)) return successRedirectForOrder(order);

  // If session is actually paid, treat as success.
  if (sessionId) {
    try {
      const session = await retrieveCheckoutSession(sessionId);
      const sessionTranId = readString(session.metadata?.tranId) || readString(session.client_reference_id);
      if (sessionTranId === order.tranId && isSessionPaid(session) && amountsMatch(toMinorUnits(order.totalAmount), session.amount_total)) {
        return handlePaymentSuccess({ tran_id: tranId, session_id: sessionId });
      }
    } catch {
      // inconclusive
    }
  }

  await ensureFailedOrCancelledRecord(order, PAYMENT_RECORD_STATUSES.cancelled, sessionId);
  await OrderModel.updateOne(
    { _id: order._id, paymentStatus: { $ne: PAYMENT_STATUSES.paid } },
    { $set: { status: ORDER_STATUSES.failed, paymentStatus: PAYMENT_STATUSES.unpaid } },
  );
  return { redirectUrl: buildClientRedirect('/payment/cancel', { tranId: order.tranId }) };
}

export async function listMyPayments(buyerEmail: string): Promise<PaymentRecordResponse[]> {
  const payments = await PaymentModel.find({ buyerEmail: buyerEmail.toLowerCase() })
    .sort({ createdAt: -1, _id: -1 })
    .lean();

  return (payments as unknown as Record<string, unknown>[]).map((payment) => toPaymentResponse(payment));
}
