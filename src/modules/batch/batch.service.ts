import type { Types } from 'mongoose';

import { BATCH_SORT_OPTIONS, BATCH_STATUSES } from '../../config/constants';
import { ApiError } from '../../utils/ApiError';
import { parseObjectId } from '../../utils/objectId';
import { escapeRegex } from '../../utils/regex';
import { BatchModel, type BatchDocument } from './batch.model';
import type { BatchListQuery } from './batch.validation';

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
  operatorEmail: string;
  farmName: string;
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
  createdAt?: Date;
}

export interface BatchListResult {
  data: BatchResponse[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

function toResponse(record: BatchRecord | BatchDocument): BatchResponse {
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
    operatorEmail: batch.operatorEmail,
    farmName: batch.farmName,
    createdAt: batch.createdAt ? batch.createdAt.toISOString() : null,
  };
}

function buildPublicFilter(query: BatchListQuery): Record<string, unknown> {
  const filter: Record<string, unknown> = { status: BATCH_STATUSES.open };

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
    data: records.map(toResponse),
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
