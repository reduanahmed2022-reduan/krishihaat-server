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
import { amountsMatch, initSslCommerzPayment, validateSslCommerzPayment } from './sslcommerz';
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

interface SslCallbackPayload {
  tran_id?: string;
  val_id?: string;
  amount?: string | number;
  currency?: string;
  status?: string;
  card_type?: string;
  value_a?: string;
  value_b?: string;
  value_c?: string;
  value_d?: string;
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
    return {
      redirectUrl: buildClientRedirect('/payment/success', { tranId: order.tranId, status: 'refund_pending' }),
    };
  }
  return {
    redirectUrl: buildClientRedirect('/payment/success', { tranId: order.tranId, status: 'success' }),
  };
}

export async function initPaymentForOrder(order: OrderResponse): Promise<PaymentInitResult> {
  const serverBase = env.BETTER_AUTH_URL.replace(/\/+$/, '');

  const { gatewayUrl } = await initSslCommerzPayment({
    total_amount: order.totalAmount,
    currency: 'BDT',
    tran_id: order.tranId,
    success_url: `${serverBase}/api/payment/success`,
    fail_url: `${serverBase}/api/payment/fail`,
    cancel_url: `${serverBase}/api/payment/cancel`,
    product_name: order.batchTitle,
    product_category: 'Agriculture',
    product_profile: 'general',
    cus_name: order.buyerName,
    cus_email: order.buyerEmail,
    cus_add1: order.deliveryAddress,
    cus_city: order.deliveryDistrict,
    cus_state: order.deliveryDistrict,
    cus_postcode: '0000',
    cus_country: 'Bangladesh',
    cus_phone: order.buyerPhone,
    shipping_method: 'NO',
    num_of_item: 1,
  });

  return { gatewayUrl, tranId: order.tranId };
}

async function findOrderOrRedirect(
  tranId: string,
  fallbackPath: '/payment/fail' | '/payment/cancel',
): Promise<{ order: OrderDocument } | { redirect: CallbackResult }> {
  const order: OrderDocument | null = await OrderModel.findOne({ tranId });
  if (!order) {
    return {
      redirect: {
        redirectUrl: buildClientRedirect(fallbackPath, {
          tranId,
          reason: 'not_found',
        }),
      },
    };
  }
  return { order };
}

async function ensureFailedOrCancelledRecord(
  order: OrderDocument,
  status: typeof PAYMENT_RECORD_STATUSES.failed | typeof PAYMENT_RECORD_STATUSES.cancelled,
  payload: SslCallbackPayload,
): Promise<void> {
  const existing: PaymentDocument | null = await PaymentModel.findOne({ tranId: order.tranId, status });
  if (existing) return;

  await PaymentModel.create({
    orderId: order._id,
    batchId: order.batchId,
    tranId: order.tranId,
    valId: readString(payload.val_id),
    amount: order.totalAmount,
    currency: 'BDT',
    status,
    cardType: readString(payload.card_type),
    buyerEmail: order.buyerEmail,
    operatorEmail: order.operatorEmail,
    cropName: order.cropName,
  });
}

export async function handlePaymentSuccess(payload: SslCallbackPayload): Promise<CallbackResult> {
  const tranId = readString(payload.tran_id);
  const valId = readString(payload.val_id);

  if (!tranId || !valId) {
    return { redirectUrl: buildClientRedirect('/payment/fail', { reason: 'invalid_callback' }) };
  }

  const found = await findOrderOrRedirect(tranId, '/payment/fail');
  if ('redirect' in found) return found.redirect;
  const { order } = found;

  if (isFinalizedSuccess(order)) {
    return successRedirectForOrder(order);
  }

  let validation;
  try {
    validation = await validateSslCommerzPayment(valId);
  } catch {
    return {
      redirectUrl: buildClientRedirect('/payment/fail', {
        tranId: order.tranId,
        reason: 'validation_failed',
      }),
    };
  }

  const validationStatus = readString(validation.status).toUpperCase();
  const validationTranId = readString(validation.tran_id);
  const validationCurrency = readString(validation.currency).toUpperCase();
  const validationValId = readString(validation.val_id) || valId;

  const isValid =
    (validationStatus === 'VALID' || validationStatus === 'VALIDATED') &&
    validationTranId === order.tranId &&
    validationCurrency === 'BDT' &&
    amountsMatch(order.totalAmount, validation.amount);

  if (!isValid) {
    await ensureFailedOrCancelledRecord(order, PAYMENT_RECORD_STATUSES.failed, payload);
    if (!isPaidOrder(order)) {
      await OrderModel.updateOne(
        { _id: order._id, paymentStatus: { $ne: PAYMENT_STATUSES.paid } },
        { $set: { status: ORDER_STATUSES.failed, paymentStatus: PAYMENT_STATUSES.unpaid } },
      );
    }
    return {
      redirectUrl: buildClientRedirect('/payment/fail', {
        tranId: order.tranId,
        reason: 'invalid_payment',
      }),
    };
  }

  const finalizeValidPayment = async (target: OrderDocument): Promise<CallbackResult> => {
    const fresh: OrderDocument | null = await OrderModel.findById(target._id);
    if (!fresh) return successRedirectForOrder(target);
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
  };

  try {
    await PaymentModel.updateOne(
      { tranId: order.tranId, status: PAYMENT_RECORD_STATUSES.valid },
      {
        $setOnInsert: {
          orderId: order._id,
          batchId: order.batchId,
          tranId: order.tranId,
          valId: validationValId,
          amount: order.totalAmount,
          currency: 'BDT',
          status: PAYMENT_RECORD_STATUSES.valid,
          cardType: readString(validation.card_type) || readString(payload.card_type),
          buyerEmail: order.buyerEmail,
          operatorEmail: order.operatorEmail,
          cropName: order.cropName,
        },
      },
      { upsert: true },
    );
  } catch (error: unknown) {
    const code = (error as { code?: unknown })?.code;
    if (code !== 11000) {
      throw error;
    }
    // Duplicate VALID payment record (race): treat as idempotent.
  }

  return finalizeValidPayment(order);
}

async function tryValidateCallback(
  order: OrderDocument,
  payload: SslCallbackPayload,
): Promise<'valid' | 'invalid' | 'inconclusive'> {
  const valId = readString(payload.val_id);
  if (!valId) return 'inconclusive';

  try {
    const validation = await validateSslCommerzPayment(valId);
    const validationStatus = readString(validation.status).toUpperCase();
    const validationTranId = readString(validation.tran_id);
    const validationCurrency = readString(validation.currency).toUpperCase();

    const isValid =
      (validationStatus === 'VALID' || validationStatus === 'VALIDATED') &&
      validationTranId === order.tranId &&
      validationCurrency === 'BDT' &&
      amountsMatch(order.totalAmount, validation.amount);

    return isValid ? 'valid' : 'invalid';
  } catch {
    // Validation unavailable - do not guess.
    return 'inconclusive';
  }
}

export async function handlePaymentFail(payload: SslCallbackPayload): Promise<CallbackResult> {
  const tranId = readString(payload.tran_id);
  if (!tranId) {
    return { redirectUrl: buildClientRedirect('/payment/fail', { reason: 'invalid_callback' }) };
  }

  const found = await findOrderOrRedirect(tranId, '/payment/fail');
  if ('redirect' in found) return found.redirect;
  const { order } = found;

  if (isFinalizedSuccess(order)) {
    return successRedirectForOrder(order);
  }

  const validation = await tryValidateCallback(order, payload);
  if (validation === 'valid') {
    // Gateway says payment is valid; do not mark failed. Reuse success handling.
    return handlePaymentSuccess({ ...payload, tran_id: tranId, val_id: readString(payload.val_id) });
  }

  if (validation === 'invalid') {
    await ensureFailedOrCancelledRecord(order, PAYMENT_RECORD_STATUSES.failed, payload);
    await OrderModel.updateOne(
      { _id: order._id, paymentStatus: { $ne: PAYMENT_STATUSES.paid } },
      { $set: { status: ORDER_STATUSES.failed, paymentStatus: PAYMENT_STATUSES.unpaid } },
    );
    return { redirectUrl: buildClientRedirect('/payment/fail', { tranId: order.tranId }) };
  }

  // Inconclusive (no val_id or validation unavailable): do not trust callback alone.
  return {
    redirectUrl: buildClientRedirect('/payment/fail', {
      tranId: order.tranId,
      reason: 'unverified_callback',
    }),
  };
}

export async function handlePaymentCancel(payload: SslCallbackPayload): Promise<CallbackResult> {
  const tranId = readString(payload.tran_id);
  if (!tranId) {
    return { redirectUrl: buildClientRedirect('/payment/cancel', { reason: 'invalid_callback' }) };
  }

  const found = await findOrderOrRedirect(tranId, '/payment/cancel');
  if ('redirect' in found) return found.redirect;
  const { order } = found;

  if (isFinalizedSuccess(order)) {
    return successRedirectForOrder(order);
  }

  const validation = await tryValidateCallback(order, payload);
  if (validation === 'valid') {
    return handlePaymentSuccess({ ...payload, tran_id: tranId, val_id: readString(payload.val_id) });
  }

  if (validation === 'invalid') {
    await ensureFailedOrCancelledRecord(order, PAYMENT_RECORD_STATUSES.cancelled, payload);
    await OrderModel.updateOne(
      { _id: order._id, paymentStatus: { $ne: PAYMENT_STATUSES.paid } },
      { $set: { status: ORDER_STATUSES.failed, paymentStatus: PAYMENT_STATUSES.unpaid } },
    );
    return { redirectUrl: buildClientRedirect('/payment/cancel', { tranId: order.tranId }) };
  }

  // Inconclusive (no val_id or validation unavailable): do not trust callback alone.
  return {
    redirectUrl: buildClientRedirect('/payment/cancel', {
      tranId: order.tranId,
      reason: 'unverified_callback',
    }),
  };
}

export async function listMyPayments(buyerEmail: string): Promise<PaymentRecordResponse[]> {
  const payments = await PaymentModel.find({ buyerEmail: buyerEmail.toLowerCase() })
    .sort({ createdAt: -1, _id: -1 })
    .lean();

  return (payments as unknown as Record<string, unknown>[]).map((payment) => toPaymentResponse(payment));
}



