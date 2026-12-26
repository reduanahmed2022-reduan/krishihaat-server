import mongoose, { type Types } from 'mongoose';

import {
  BATCH_SORT_OPTIONS,
  BATCH_STATUSES,
  DISPLAY_GROUPS,
  ORDER_STATUSES,
  PAYMENT_STATUSES,
  ROLES,
} from '../../config/constants';
import type { AuthUser } from '../../types/auth';
import { ApiError } from '../../utils/ApiError';
import { parseObjectId } from '../../utils/objectId';
import { escapeRegex } from '../../utils/regex';
import { BatchModel, type BatchDocument } from './batch.model';
import { CropModel, type CropDocument } from '../crop/crop.model';
import { OrderModel } from '../order/order.model';
import {
  ACTIVE_SALE_PAYMENT_STATUSES,
  SOLD_ORDER_STATUSES,
  getRevenueSummary,
  orderCountsAsSold,
} from '../payment/payment.metrics';
import {
  batchStatusSchema,
  createBatchSchema,
  updateBatchSchema,
  type BatchListQuery,
  type CreateBatchInput,
  type UpdateBatchInput,
} from './batch.validation';

export interface BatchResponse {
  id: string;
  cropId: string;
  cropName: string;
  category: string;
  title: string;
  description: string;
  image: string;
  district: string;
  harvestDate: string;
  totalKg: number;
  availableKg: number;
  pricePerKg: number;
  minOrderKg: number;
  deliveryCharge: number;
  status: string;
  operatorName: string;
  operatorEmail?: string;
  farmName: string;
  displayGroup?: 'homepage' | 'harvest';
  createdAt: string | null;
}

interface BatchRecord {
  _id: Types.ObjectId;
  cropId: Types.ObjectId;
  cropName: string;
  category: string;
  title: string;
  description: string;
  image: string;
  district: string;
  harvestDate: Date;
  totalKg: number;
  availableKg: number;
  pricePerKg: number;
  minOrderKg: number;
  deliveryCharge: number;
  status: string;
  operatorName: string;
  operatorEmail: string;
  farmName: string;
  displayGroup?: 'homepage' | 'harvest';
  createdAt?: Date;
}

export interface BatchListResult {
  data: BatchResponse[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

interface UserIdentityRecord {
  name?: unknown;
  email?: unknown;
  farmName?: unknown;
}

interface OrderRecord {
  quantityKg?: unknown;
  status?: unknown;
  paymentStatus?: unknown;
}

export interface DeleteEligibility {
  allowed: boolean;
  reason: string | null;
}

function getDb() {
  const db = mongoose.connection.db;
  if (!db) {
    throw new Error('Database connection is not available.');
  }
  return db;
}

function toResponse(record: BatchRecord | BatchDocument, options?: { includeOperatorEmail?: boolean }): BatchResponse {
  const batch =
    'toObject' in record ? (record.toObject() as unknown as BatchRecord) : record;

  return {
    id: String(batch._id),
    cropId: String(batch.cropId),
    cropName: batch.cropName,
    category: batch.category,
    title: batch.title,
    description: batch.description,
    image: batch.image,
    district: batch.district,
    harvestDate: batch.harvestDate.toISOString(),
    totalKg: batch.totalKg,
    availableKg: batch.availableKg,
    pricePerKg: batch.pricePerKg,
    minOrderKg: batch.minOrderKg,
    deliveryCharge: batch.deliveryCharge,
    status: batch.status,
    operatorName: batch.operatorName,
    ...(options?.includeOperatorEmail ? { operatorEmail: batch.operatorEmail } : {}),
    farmName: batch.farmName,
    displayGroup: batch.displayGroup,
    createdAt: batch.createdAt ? batch.createdAt.toISOString() : null,
  };
}

function buildPublicFilter(query: BatchListQuery): Record<string, unknown> {
  const filter: Record<string, unknown> = {
    status: BATCH_STATUSES.open,
    // Public marketplace hides harvests whose harvest date has passed.
    // Sold-out batches remain visible (badge shown client-side).
    harvestDate: { $gt: new Date() },
  };

  if (query.search) {
    const pattern = `.*${escapeRegex(query.search)}.*`;
    const options = 'i';
    filter.$or = [
      { title: { $regex: pattern, $options: options } },
      { cropName: { $regex: pattern, $options: options } },
    ];
  }
  if (query.category) filter.category = query.category;
  if (query.district) filter.district = query.district;
  if (query.available === 'true') filter.availableKg = { $gt: 0 };
  if (query.group) filter.displayGroup = query.group;

  return filter;
}

function buildSort(sort: BatchListQuery['sort']): Record<string, 1 | -1> {
  switch (sort) {
    case BATCH_SORT_OPTIONS.priceAsc:
      return { pricePerKg: 1, _id: -1 };
    case BATCH_SORT_OPTIONS.priceDesc:
      return { pricePerKg: -1, _id: -1 };
    case BATCH_SORT_OPTIONS.harvestAsc:
      return { harvestDate: 1, _id: -1 };
    default:
      return { createdAt: -1, _id: -1 };
  }
}

export async function listPublicBatches(query: BatchListQuery): Promise<BatchListResult> {
  const filter = buildPublicFilter(query);
  const sort = buildSort(query.sort);
  const skip = (query.page - 1) * query.limit;

  const [records, total] = await Promise.all([
    BatchModel.find(filter).sort(sort).skip(skip).limit(query.limit).lean<BatchRecord[]>(),
    BatchModel.countDocuments(filter),
  ]);

  return {
    data: records.map((record) => toResponse(record)),
    total,
    page: query.page,
    limit: query.limit,
    totalPages: total === 0 ? 0 : Math.ceil(total / query.limit),
  };
}

export async function getPublicBatch(rawId: string): Promise<BatchResponse> {
  const batchId = parseObjectId(rawId, 'batch ID');
  const record = await BatchModel.findById(batchId).lean<BatchRecord | null>();

  if (!record) {
    throw ApiError.notFound('Batch not found.');
  }

  return toResponse(record);
}

export function assertVerifiedOperator(authUser: AuthUser): void {
  if (authUser.role !== ROLES.operator) {
    throw ApiError.forbidden('Only operators can manage batches.');
  }
  if (!authUser.isVerified) {
    throw ApiError.forbidden('Your operator account must be verified by an admin before you can manage batches.');
  }
}

async function resolveActiveCrop(rawCropId: string): Promise<CropDocument> {
  const cropId = parseObjectId(rawCropId, 'crop ID');
  const crop = await CropModel.findById<CropDocument | null>(cropId);

  if (!crop) {
    throw ApiError.notFound('Crop not found.');
  }
  if (!crop.isActive) {
    throw ApiError.badRequest('Only active crops can be used for new batches.');
  }

  return crop;
}

async function resolveOperatorIdentity(authUser: AuthUser): Promise<{
  operatorName: string;
  operatorEmail: string;
  farmName: string;
}> {
  const filter =
    mongoose.isValidObjectId(authUser.id)
      ? { _id: new mongoose.Types.ObjectId(authUser.id) }
      : { $or: [{ id: authUser.id }, { email: authUser.email.toLowerCase() }] };

  const record = await getDb().collection<UserIdentityRecord>('user').findOne(filter, {
    projection: { name: 1, email: 1, farmName: 1 },
  });

  const operatorName = typeof record?.name === 'string' ? record.name.trim() : '';
  const operatorEmail = typeof record?.email === 'string' ? record.email.toLowerCase() : '';
  const farmName = typeof record?.farmName === 'string' ? record.farmName.trim() : '';

  if (!operatorName || !operatorEmail || !farmName) {
    throw ApiError.unauthorized('Authenticated operator profile is incomplete.');
  }

  return { operatorName, operatorEmail, farmName };
}

function parseCreateInput(input: unknown): CreateBatchInput {
  const parsed = createBatchSchema.safeParse(input);
  if (!parsed.success) {
    throw ApiError.badRequest(parsed.error.issues[0]?.message ?? 'Invalid batch data.');
  }
  return parsed.data;
}

function parseUpdateInput(input: unknown): UpdateBatchInput {
  const parsed = updateBatchSchema.safeParse(input);
  if (!parsed.success) {
    throw ApiError.badRequest(parsed.error.issues[0]?.message ?? 'Invalid batch data.');
  }
  return parsed.data;
}

export function assertBatchOwnership(authUser: AuthUser, batch: BatchRecord | BatchDocument): void {
  if (batch.operatorEmail.toLowerCase() !== authUser.email.toLowerCase()) {
    throw ApiError.forbidden('You can only manage your own batches.');
  }
}

function assertOpenForEdit(batch: BatchRecord | BatchDocument): void {
  if (batch.status !== BATCH_STATUSES.open) {
    throw ApiError.conflict('Only open batches can be edited.');
  }
}

function assertMinOrderFitsTotal(totalKg: number, minOrderKg: number): void {
  if (minOrderKg > totalKg) {
    throw ApiError.badRequest('Minimum order kg cannot be greater than total kg.');
  }
}

export async function getSoldKg(batchId: string | Types.ObjectId): Promise<number> {
  const objectId = typeof batchId === 'string' ? parseObjectId(batchId, 'batch ID') : batchId;
  const orders = await getDb()
    .collection<OrderRecord>('orders')
    .find({
      batchId: objectId,
      status: { $in: [...SOLD_ORDER_STATUSES] },
      paymentStatus: { $in: [...ACTIVE_SALE_PAYMENT_STATUSES] },
    })
    .project({ quantityKg: 1 })
    .toArray();

  return orders.reduce((total, order) => {
    if (typeof order.quantityKg !== 'number' || !Number.isFinite(order.quantityKg)) {
      return total;
    }
    return total + order.quantityKg;
  }, 0);
}

export async function createOperatorBatch(
  authUser: AuthUser,
  input: unknown,
): Promise<BatchResponse> {
  assertVerifiedOperator(authUser);
  const parsed = parseCreateInput(input);
  const crop = await resolveActiveCrop(parsed.cropId);
  const identity = await resolveOperatorIdentity(authUser);

  const created = (await BatchModel.create({
    ...parsed,
    cropId: crop._id,
    cropName: crop.name,
    category: crop.category,
    availableKg: parsed.totalKg,
    displayGroup: DISPLAY_GROUPS.homepage,
    status: BATCH_STATUSES.open,
    ...identity,
  })) as BatchDocument;

  return toResponse(created, { includeOperatorEmail: true });
}

export async function listMyBatches(authUser: AuthUser): Promise<BatchResponse[]> {
  const records = await BatchModel.find({ operatorEmail: authUser.email.toLowerCase() })
    .sort({ createdAt: -1, _id: -1 })
    .lean<BatchRecord[]>();
  return records.map((record) => toResponse(record, { includeOperatorEmail: true }));
}

async function getOwnedBatch(authUser: AuthUser, rawBatchId: string): Promise<{ batch: BatchDocument; batchId: Types.ObjectId }> {
  const batchId = parseObjectId(rawBatchId, 'batch ID');
  const batch = await BatchModel.findById<BatchDocument | null>(batchId);
  if (!batch) {
    throw ApiError.notFound('Batch not found.');
  }
  assertBatchOwnership(authUser, batch);
  return { batch, batchId };
}

export async function updateOperatorBatch(
  authUser: AuthUser,
  rawBatchId: string,
  input: unknown,
): Promise<BatchResponse> {
  assertVerifiedOperator(authUser);
  const parsed = parseUpdateInput(input);
  const { batch, batchId } = await getOwnedBatch(authUser, rawBatchId);
  assertOpenForEdit(batch);

  const update: Record<string, unknown> = {};
  if (parsed.cropId !== undefined) {
    const crop = await resolveActiveCrop(parsed.cropId);
    update.cropId = crop._id;
    update.cropName = crop.name;
    update.category = crop.category;
  }
  if (parsed.title !== undefined) update.title = parsed.title;
  if (parsed.description !== undefined) update.description = parsed.description;
  if (parsed.image !== undefined) update.image = parsed.image;
  if (parsed.district !== undefined) update.district = parsed.district;
  if (parsed.harvestDate !== undefined) update.harvestDate = parsed.harvestDate;
  if (parsed.pricePerKg !== undefined) update.pricePerKg = parsed.pricePerKg;
  if (parsed.minOrderKg !== undefined) update.minOrderKg = parsed.minOrderKg;
  if (parsed.deliveryCharge !== undefined) update.deliveryCharge = parsed.deliveryCharge;

  const nextTotalKg = parsed.totalKg ?? batch.totalKg;
  const nextMinOrderKg = parsed.minOrderKg ?? batch.minOrderKg;
  assertMinOrderFitsTotal(nextTotalKg, nextMinOrderKg);

  if (parsed.totalKg !== undefined) {
    const soldKg = await getSoldKg(batchId);
    if (nextTotalKg < soldKg) {
      throw ApiError.conflict('Total kg cannot be lower than the kg already sold.');
    }
    // availableKg already reflects sold AND reserved stock. Derive from the batch's own
    // decremented amount so a concurrent reservation cannot be clobbered by this edit.
    const alreadyCommittedKg = Math.max(0, batch.totalKg - batch.availableKg);
    const nextAvailableKg = nextTotalKg - alreadyCommittedKg;
    if (nextAvailableKg < 0) {
      throw ApiError.conflict('Total kg cannot be lower than the kg already reserved or sold.');
    }
    update.totalKg = nextTotalKg;
    update.availableKg = nextAvailableKg;
  }

  // CAS on status (and on availableKg when stock is edited): a concurrent cancellation or
  // reservation must not be overwritten by this update.
  const filter: Record<string, unknown> = { _id: batchId, status: BATCH_STATUSES.open };
  if (parsed.totalKg !== undefined) {
    filter.availableKg = batch.availableKg;
  }

  const updated = await BatchModel.findOneAndUpdate<BatchDocument | null>(
    filter,
    { $set: update },
    { new: true, runValidators: true },
  );

  if (!updated) {
    const current = await BatchModel.findById<BatchDocument | null>(batchId);
    if (!current) {
      throw ApiError.notFound('Batch not found.');
    }
    if (current.status !== BATCH_STATUSES.open) {
      throw ApiError.conflict('Batch is no longer open for editing. Please refresh and retry.');
    }
    throw ApiError.conflict('Batch stock changed concurrently. Please refresh and retry.');
  }
  return toResponse(updated, { includeOperatorEmail: true });
}

export async function checkBatchDeleteEligibility(
  rawBatchId: string | Types.ObjectId,
  authUser?: AuthUser,
): Promise<DeleteEligibility> {
  const batchId =
    typeof rawBatchId === 'string' ? parseObjectId(rawBatchId, 'batch ID') : rawBatchId;
  const batch = await BatchModel.findById<BatchDocument | null>(batchId);

  if (!batch) {
    throw ApiError.notFound('Batch not found.');
  }
  if (authUser) {
    assertVerifiedOperator(authUser);
    assertBatchOwnership(authUser, batch);
  }

  if (batch.status === BATCH_STATUSES.dispatched || batch.status === BATCH_STATUSES.delivered) {
    return { allowed: false, reason: 'Dispatched or delivered batches cannot be deleted.' };
  }

  const blockingOrders = await getDb().collection<OrderRecord>('orders').countDocuments({
    batchId,
    $or: [
      {
        status: {
          $in: [ORDER_STATUSES.confirmed, ORDER_STATUSES.dispatched, ORDER_STATUSES.delivered],
        },
      },
      { paymentStatus: { $in: [PAYMENT_STATUSES.paid, PAYMENT_STATUSES.refundPending] } },
    ],
  });

  if (blockingOrders > 0) {
    return { allowed: false, reason: 'Batches with confirmed or paid orders cannot be deleted.' };
  }

  return { allowed: true, reason: null };
}

export async function deleteOperatorBatch(
  authUser: AuthUser,
  rawBatchId: string,
): Promise<{ id: string }> {
  assertVerifiedOperator(authUser);
  const { batchId } = await getOwnedBatch(authUser, rawBatchId);

  const eligibility = await checkBatchDeleteEligibility(batchId, authUser);
  if (!eligibility.allowed) {
    throw ApiError.conflict(eligibility.reason ?? 'This batch cannot be deleted.');
  }

  const result = await BatchModel.deleteOne({ _id: batchId });
  if (result.deletedCount === 0) {
    throw ApiError.notFound('Batch not found.');
  }

  return { id: batchId.toHexString() };
}

export async function getOwnedBatchForOperator(authUser: AuthUser, rawBatchId: string): Promise<BatchDocument> {
  const { batch } = await getOwnedBatch(authUser, rawBatchId);
  return batch;
}

const ALLOWED_TRANSITIONS: Record<string, string[]> = {
  [BATCH_STATUSES.open]: [BATCH_STATUSES.dispatched, BATCH_STATUSES.cancelled],
  [BATCH_STATUSES.dispatched]: [BATCH_STATUSES.delivered],
};

function assertAllowedTransition(current: string, next: string): void {
  const allowed = ALLOWED_TRANSITIONS[current] ?? [];
  if (!allowed.includes(next)) {
    if (current === BATCH_STATUSES.delivered || current === BATCH_STATUSES.cancelled) {
      throw ApiError.conflict(`This batch is already ${current} and cannot be changed.`);
    }
    throw ApiError.badRequest(`Cannot change batch status from ${current} to ${next}.`);
  }
}

// Cancels the orders of a batch that is being cancelled and keeps their inventory
// reservation markers consistent with what the batch actually reserved:
// - pending reservation that already took stock -> 'reserved'
// - pending reservation that never took stock      -> 'released'
// - every other (legacy/finalized) marker is left untouched.
export async function cancelOrdersForCancelledBatch(
  batchId: Types.ObjectId,
  reservedOrderIds: Types.ObjectId[],
  session?: mongoose.ClientSession,
): Promise<void> {
  const options = session ? { session } : undefined;
  const reserved = reservedOrderIds ?? [];

  // Unpaid orders have no captured money: cancel them without inventing a refund.
  await OrderModel.updateMany(
    { batchId, status: ORDER_STATUSES.confirmed, paymentStatus: PAYMENT_STATUSES.unpaid },
    { $set: { status: ORDER_STATUSES.cancelled } },
    options,
  );

  // A pending reservation that already took stock keeps the reservation marker.
  await OrderModel.updateMany(
    { batchId, status: ORDER_STATUSES.confirmed, paymentStatus: PAYMENT_STATUSES.paid, stockReservationState: 'pending', _id: { $in: reserved } },
    {
      $set: {
        status: ORDER_STATUSES.cancelled,
        paymentStatus: PAYMENT_STATUSES.refundPending,
        stockReservationState: 'reserved',
      },
    },
    options,
  );

  // A pending reservation that never took stock is released.
  await OrderModel.updateMany(
    { batchId, status: ORDER_STATUSES.confirmed, paymentStatus: PAYMENT_STATUSES.paid, stockReservationState: 'pending', _id: { $nin: reserved } },
    {
      $set: {
        status: ORDER_STATUSES.cancelled,
        paymentStatus: PAYMENT_STATUSES.refundPending,
        stockReservationState: 'released',
      },
    },
    options,
  );

  // Captured money still needs a refund; stock stays reserved until the refund completes.
  await OrderModel.updateMany(
    { batchId, status: ORDER_STATUSES.confirmed, paymentStatus: PAYMENT_STATUSES.paid },
    { $set: { status: ORDER_STATUSES.cancelled, paymentStatus: PAYMENT_STATUSES.refundPending } },
    options,
  );

  // Orders that already have a refund outcome keep it.
  await OrderModel.updateMany(
    { batchId, status: ORDER_STATUSES.confirmed, paymentStatus: { $in: [PAYMENT_STATUSES.refundPending, PAYMENT_STATUSES.refunded] } },
    { $set: { status: ORDER_STATUSES.cancelled } },
    options,
  );
}

async function getReservedOrderIds(
  batchId: Types.ObjectId,
  session?: mongoose.ClientSession,
): Promise<Types.ObjectId[]> {
  const query = BatchModel.findById(batchId).select({ reservedOrderIds: 1 });
  if (session) query.session(session);
  const batch = (await query.lean()) as { reservedOrderIds?: Types.ObjectId[] } | null;
  return batch?.reservedOrderIds ?? [];
}

async function runStatusTransition(
  batchId: Types.ObjectId,
  currentStatus: string,
  nextStatus: string,
): Promise<void> {
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      if (currentStatus === BATCH_STATUSES.open && nextStatus === BATCH_STATUSES.dispatched) {
        await OrderModel.updateMany(
          { batchId, status: ORDER_STATUSES.confirmed, paymentStatus: { $nin: [PAYMENT_STATUSES.refundPending, PAYMENT_STATUSES.refunded] } },
          { $set: { status: ORDER_STATUSES.dispatched } },
          { session },
        );
      } else if (currentStatus === BATCH_STATUSES.dispatched && nextStatus === BATCH_STATUSES.delivered) {
        await OrderModel.updateMany(
          { batchId, status: ORDER_STATUSES.dispatched, paymentStatus: { $nin: [PAYMENT_STATUSES.refundPending, PAYMENT_STATUSES.refunded] } },
          { $set: { status: ORDER_STATUSES.delivered } },
          { session },
        );
      } else if (currentStatus === BATCH_STATUSES.open && nextStatus === BATCH_STATUSES.cancelled) {
        // Re-read inside the transaction so the reservation partition is not based on a stale snapshot.
        const reservedOrderIds = await getReservedOrderIds(batchId, session);
        await cancelOrdersForCancelledBatch(batchId, reservedOrderIds, session);
      }

      const updated = await BatchModel.updateOne(
        { _id: batchId, status: currentStatus },
        { $set: { status: nextStatus } },
        { session },
      );
      if (updated.matchedCount === 0) {
        throw ApiError.conflict('Batch status changed before the update could be completed. Please retry.');
      }
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : '';
    const code = (error as { code?: unknown })?.code;
    const unsupportedTransaction = message.includes('Transaction numbers are only allowed') || code === 20;
    if (!unsupportedTransaction) {
      throw error;
    }

    if (currentStatus === BATCH_STATUSES.open && nextStatus === BATCH_STATUSES.dispatched) {
      const batchResult = await BatchModel.updateOne({ _id: batchId, status: currentStatus }, { $set: { status: nextStatus } });
      if (batchResult.matchedCount === 0) throw ApiError.conflict('Batch status changed before the update could be completed. Please retry.');
      await OrderModel.updateMany({ batchId, status: ORDER_STATUSES.confirmed, paymentStatus: { $nin: [PAYMENT_STATUSES.refundPending, PAYMENT_STATUSES.refunded] } }, { $set: { status: ORDER_STATUSES.dispatched } });
    } else if (currentStatus === BATCH_STATUSES.dispatched && nextStatus === BATCH_STATUSES.delivered) {
      const batchResult = await BatchModel.updateOne({ _id: batchId, status: currentStatus }, { $set: { status: nextStatus } });
      if (batchResult.matchedCount === 0) throw ApiError.conflict('Batch status changed before the update could be completed. Please retry.');
      await OrderModel.updateMany({ batchId, status: ORDER_STATUSES.dispatched, paymentStatus: { $nin: [PAYMENT_STATUSES.refundPending, PAYMENT_STATUSES.refunded] } }, { $set: { status: ORDER_STATUSES.delivered } });
    } else if (currentStatus === BATCH_STATUSES.open && nextStatus === BATCH_STATUSES.cancelled) {
      const batchResult = await BatchModel.updateOne({ _id: batchId, status: currentStatus }, { $set: { status: nextStatus } });
      if (batchResult.matchedCount === 0) throw ApiError.conflict('Batch status changed before the update could be completed. Please retry.');
      const reservedOrderIds = await getReservedOrderIds(batchId);
      await cancelOrdersForCancelledBatch(batchId, reservedOrderIds);
    }
  } finally {
    await session.endSession();
  }
}

export interface BatchOrderSummary {
  totalOrders: number;
  totalKgSold: number;
  kgLeft: number;
  revenueBdt: number;
  netRevenueBdt: number;
}

export interface BatchOrderBuyerRow {
  id: string;
  buyerName: string;
  buyerPhone: string;
  deliveryDistrict: string;
  deliveryAddress: string;
  quantityKg: number;
  totalAmount: number;
  status: string;
  paymentStatus: string;
  createdAt: string | null;
}

export interface BatchOrdersResult {
  batch: BatchResponse;
  summary: BatchOrderSummary;
  orders: BatchOrderBuyerRow[];
}

export async function getOperatorBatchOrders(authUser: AuthUser, rawBatchId: string): Promise<BatchOrdersResult> {
  assertVerifiedOperator(authUser);
  const { batch, batchId } = await getOwnedBatch(authUser, rawBatchId);

  const orders = await OrderModel.find({ batchId })
    .sort({ createdAt: -1, _id: -1 })
    .lean<Array<Record<string, unknown>>>();

  let totalKgSold = 0;
  for (const order of orders) {
    if (orderCountsAsSold({ status: order.status, paymentStatus: order.paymentStatus })) {
      totalKgSold += typeof order.quantityKg === 'number' ? order.quantityKg : 0;
    }
  }

  const revenue = await getRevenueSummary({ batchId });

  const rows: BatchOrderBuyerRow[] = orders.map((order) => ({
    id: String(order._id),
    buyerName: typeof order.buyerName === 'string' ? order.buyerName : '',
    buyerPhone: typeof order.buyerPhone === 'string' ? order.buyerPhone : '',
    deliveryDistrict: typeof order.deliveryDistrict === 'string' ? order.deliveryDistrict : '',
    deliveryAddress: typeof order.deliveryAddress === 'string' ? order.deliveryAddress : '',
    quantityKg: typeof order.quantityKg === 'number' ? order.quantityKg : 0,
    totalAmount: typeof order.totalAmount === 'number' ? order.totalAmount : 0,
    status: typeof order.status === 'string' ? order.status : '',
    paymentStatus: typeof order.paymentStatus === 'string' ? order.paymentStatus : '',
    createdAt: order.createdAt instanceof Date ? order.createdAt.toISOString() : null,
  }));

  return {
    batch: toResponse(batch, { includeOperatorEmail: true }),
    summary: {
      totalOrders: orders.length,
      totalKgSold,
      kgLeft: batch.availableKg,
      revenueBdt: revenue.grossRevenueBdt,
      netRevenueBdt: revenue.netRevenueBdt,
    },
    orders: rows,
  };
}

export async function changeOperatorBatchStatus(
  authUser: AuthUser,
  rawBatchId: string,
  input: unknown,
): Promise<BatchResponse> {
  assertVerifiedOperator(authUser);
  const parsed = batchStatusSchema.safeParse(input);
  if (!parsed.success) {
    throw ApiError.badRequest(parsed.error.issues[0]?.message ?? 'Invalid batch status.');
  }

  const { batch, batchId } = await getOwnedBatch(authUser, rawBatchId);
  const nextStatus = parsed.data.status;

  // Retry-idempotent cancellation: a previous attempt may have cancelled the batch
  // but crashed before reconciling its orders. Re-run reconciliation instead of
  // failing on the terminal 'cancelled' state.
  if (batch.status === BATCH_STATUSES.cancelled && nextStatus === BATCH_STATUSES.cancelled) {
    const reservedOrderIds = await getReservedOrderIds(batchId);
    await cancelOrdersForCancelledBatch(batchId, reservedOrderIds);
    const reconciled = await BatchModel.findById<BatchDocument | null>(batchId);
    if (!reconciled) {
      throw ApiError.notFound('Batch not found.');
    }
    return toResponse(reconciled, { includeOperatorEmail: true });
  }

  assertAllowedTransition(batch.status, nextStatus);

  await runStatusTransition(batchId, batch.status, nextStatus);

  const updated = await BatchModel.findById<BatchDocument | null>(batchId);
  if (!updated) {
    throw ApiError.notFound('Batch not found.');
  }
  return toResponse(updated, { includeOperatorEmail: true });
}

