import { BatchModel } from '../batch/batch.model';
import type { Types } from 'mongoose';

import { ApiError } from '../../utils/ApiError';
import { escapeRegex } from '../../utils/regex';
import { isDuplicateKeyError, parseObjectId } from '../../utils/objectId';
import { CropModel, type CropDocument } from './crop.model';
import type { createCropSchema, updateCropSchema } from './crop.validation';
import type { z } from 'zod';

type CreateCropInput = z.infer<typeof createCropSchema>;
type UpdateCropInput = z.infer<typeof updateCropSchema>;

export interface CropResponse {
  id: string;
  name: string;
  category: string;
  image: string;
  season: string;
  description: string;
  isActive: boolean;
  createdAt: string | null;
}

interface CropRecord {
  _id: Types.ObjectId;
  name: string;
  category: string;
  image: string;
  season: string;
  description: string;
  isActive: boolean;
  createdAt?: Date;
}

function toResponse(crop: CropDocument): CropResponse {
  const record = crop.toObject();

  return {
    id: String(record._id),
    name: record.name,
    category: record.category,
    image: record.image,
    season: record.season,
    description: record.description,
    isActive: record.isActive,
    createdAt: record.createdAt ? record.createdAt.toISOString() : null,
  };
}

function duplicateNameConflict(): ApiError {
  return ApiError.conflict('A crop with this name already exists.');
}

async function assertNameIsAvailable(name: string, excludeId?: string): Promise<void> {
  const filter: Record<string, unknown> = {
    name: { $regex: `^${escapeRegex(name)}$`, $options: 'i' },
  };
  if (excludeId) {
    filter._id = { $ne: excludeId };
  }

  const existing = await CropModel.exists(filter);
  if (existing) {
    throw duplicateNameConflict();
  }
}

export async function listCrops(activeOnly: boolean): Promise<CropResponse[]> {
  const filter = activeOnly ? { isActive: true } : {};
  const crops = await CropModel.find(filter).sort({ name: 1 }).lean<CropRecord[]>();

  return crops.map((crop) => ({
    id: String(crop._id),
    name: crop.name,
    category: crop.category,
    image: crop.image,
    season: crop.season,
    description: crop.description,
    isActive: crop.isActive,
    createdAt: crop.createdAt ? crop.createdAt.toISOString() : null,
  }));
}

export async function createCrop(input: CreateCropInput): Promise<CropResponse> {
  await assertNameIsAvailable(input.name);

  try {
    const crop = (await CropModel.create(input)) as CropDocument;
    return toResponse(crop);
  } catch (error: unknown) {
    if (isDuplicateKeyError(error)) {
      throw duplicateNameConflict();
    }
    throw error;
  }
}

export async function updateCrop(rawId: string, input: UpdateCropInput): Promise<CropResponse> {
  const cropId = parseObjectId(rawId, 'crop ID');
  const existing = await CropModel.findById<CropDocument | null>(cropId);
  if (!existing) {
    throw ApiError.notFound('Crop not found.');
  }

  if (input.name !== undefined && input.name.toLowerCase() !== existing.name.toLowerCase()) {
    await assertNameIsAvailable(input.name, cropId.toHexString());
  }

  try {
    const updated = await CropModel.findByIdAndUpdate<CropDocument | null>(
      cropId,
      { $set: input },
      { new: true, runValidators: true },
    );
    if (!updated) {
      throw ApiError.notFound('Crop not found.');
    }
    return toResponse(updated);
  } catch (error: unknown) {
    if (isDuplicateKeyError(error)) {
      throw duplicateNameConflict();
    }
    throw error;
  }
}

export async function deleteCrop(rawId: string): Promise<{ id: string }> {
  const cropId = parseObjectId(rawId, 'crop ID');
  const existing = await CropModel.findById<CropDocument | null>(cropId).select('_id');
  if (!existing) {
    throw ApiError.notFound('Crop not found.');
  }

  const usedByBatch = await BatchModel.exists({ cropId });
  if (usedByBatch) {
    throw ApiError.conflict(
      'This crop is used by one or more batches. Deactivate it instead of deleting it.',
    );
  }

  const result = await CropModel.deleteOne({ _id: cropId });
  if (result.deletedCount === 0) {
    throw ApiError.notFound('Crop not found.');
  }

  return { id: cropId.toHexString() };
}
