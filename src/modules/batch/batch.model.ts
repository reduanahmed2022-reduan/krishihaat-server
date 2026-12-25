import {
  Schema,
  model,
  models,
  type HydratedDocument,
  type InferSchemaType,
  type Types,
} from 'mongoose';

import { BATCH_STATUSES, CROP_CATEGORIES, DISPLAY_GROUPS } from '../../config/constants';
import { DISTRICTS } from '../../utils/districts';

const batchSchema = new Schema(
  {
    cropId: {
      type: Schema.Types.ObjectId,
      ref: 'Crop',
      required: [true, 'Crop reference is required'],
      index: true,
    },
    cropName: {
      type: String,
      required: [true, 'Crop name is required'],
      trim: true,
    },
    category: {
      type: String,
      required: [true, 'Category is required'],
      enum: {
        values: CROP_CATEGORIES,
        message: 'Invalid crop category',
      },
    },
    title: {
      type: String,
      required: [true, 'Batch title is required'],
      trim: true,
    },
    description: {
      type: String,
      required: [true, 'Batch description is required'],
      trim: true,
    },
    image: {
      type: String,
      required: [true, 'Batch image is required'],
      trim: true,
    },
    district: {
      type: String,
      required: [true, 'District is required'],
      enum: {
        values: DISTRICTS,
        message: 'Invalid district',
      },
    },
    harvestDate: {
      type: Date,
      required: [true, 'Harvest date is required'],
    },
    totalKg: {
      type: Number,
      required: [true, 'Total kg is required'],
      min: [0.01, 'Total kg must be positive'],
    },
    availableKg: {
      type: Number,
      required: [true, 'Available kg is required'],
      min: [0, 'Available kg cannot be negative'],
    },
    pricePerKg: {
      type: Number,
      required: [true, 'Price per kg is required'],
      min: [0.01, 'Price per kg must be positive'],
    },
    minOrderKg: {
      type: Number,
      required: [true, 'Minimum order kg is required'],
      min: [1, 'Minimum order must be at least 1 kg'],
      validate: {
        validator: (value: number) => Number.isInteger(value),
        message: 'Minimum order must be a whole number',
      },
    },
    deliveryCharge: {
      type: Number,
      required: [true, 'Delivery charge is required'],
      min: [0, 'Delivery charge cannot be negative'],
      default: 0,
    },
    status: {
      type: String,
      enum: {
        values: Object.values(BATCH_STATUSES),
        message: 'Invalid batch status',
      },
      default: BATCH_STATUSES.open,
    },
    operatorName: {
      type: String,
      required: [true, 'Operator name is required'],
      trim: true,
    },
    operatorEmail: {
      type: String,
      required: [true, 'Operator email is required'],
      trim: true,
      lowercase: true,
      index: true,
    },
    farmName: {
      type: String,
      required: [true, 'Farm name is required'],
      trim: true,
    },
    // Optional display grouping for frontend sections (homepage vs harvest listing).
    displayGroup: {
      type: String,
      enum: {
        values: Object.values(DISPLAY_GROUPS),
        message: 'Invalid display group',
      },
      default: undefined,
      index: true,
    },
    // Order IDs whose inventory has been reserved/decremented on this batch.
    // Used to make stock reservation idempotent across retries/crashes.
    reservedOrderIds: {
      type: [{ type: Schema.Types.ObjectId, ref: 'Order' }],
      default: undefined,
    },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
    versionKey: false,
  },
);

batchSchema.index({ status: 1, harvestDate: 1 });
batchSchema.index({ category: 1 });
batchSchema.index({ district: 1 });

export type Batch = InferSchemaType<typeof batchSchema> & { cropId: Types.ObjectId };
export type BatchDocument = HydratedDocument<Batch>;

export const BatchModel = models.Batch ?? model('Batch', batchSchema);

