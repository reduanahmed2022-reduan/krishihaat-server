import { Schema, model, models, type HydratedDocument, type InferSchemaType } from 'mongoose';

import { CROP_CATEGORIES } from '../../config/constants';

const cropSchema = new Schema(
  {
    name: {
      type: String,
      required: [true, 'Crop name is required'],
      trim: true,
      unique: true,
    },
    category: {
      type: String,
      required: [true, 'Crop category is required'],
      enum: {
        values: CROP_CATEGORIES,
        message: 'Invalid crop category',
      },
    },
    image: {
      type: String,
      required: [true, 'Crop image is required'],
      trim: true,
    },
    season: {
      type: String,
      required: [true, 'Crop season is required'],
      trim: true,
    },
    description: {
      type: String,
      required: [true, 'Crop description is required'],
      trim: true,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
    versionKey: false,
  },
);

cropSchema.index({ isActive: 1 });

export type Crop = InferSchemaType<typeof cropSchema>;
export type CropDocument = HydratedDocument<Crop>;

export const CropModel = models.Crop ?? model('Crop', cropSchema);
