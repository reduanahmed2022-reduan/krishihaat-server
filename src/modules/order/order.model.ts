import {
  Schema,
  model,
  models,
  type HydratedDocument,
  type InferSchemaType,
  type Types,
} from 'mongoose';

import { ORDER_STATUSES, PAYMENT_STATUSES } from '../../config/constants';
import { DISTRICTS } from '../../utils/districts';

const orderSchema = new Schema(
  {
    batchId: {
      type: Schema.Types.ObjectId,
      ref: 'Batch',
      required: [true, 'Batch reference is required'],
      index: true,
    },
    batchTitle: {
      type: String,
      required: [true, 'Batch title is required'],
      trim: true,
    },
    cropName: {
      type: String,
      required: [true, 'Crop name is required'],
      trim: true,
    },
    image: {
      type: String,
      required: [true, 'Batch image is required'],
      trim: true,
    },
    harvestDate: {
      type: Date,
      required: [true, 'Harvest date is required'],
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
    buyerName: {
      type: String,
      required: [true, 'Buyer name is required'],
      trim: true,
    },
    buyerEmail: {
      type: String,
      required: [true, 'Buyer email is required'],
      trim: true,
      lowercase: true,
      index: true,
    },
    buyerPhone: {
      type: String,
      required: [true, 'Buyer phone is required'],
      trim: true,
    },
    deliveryAddress: {
      type: String,
      required: [true, 'Delivery address is required'],
      trim: true,
    },
    deliveryDistrict: {
      type: String,
      required: [true, 'Delivery district is required'],
      enum: {
        values: DISTRICTS,
        message: 'Invalid delivery district',
      },
    },
    quantityKg: {
      type: Number,
      required: [true, 'Quantity is required'],
      min: [1, 'Quantity must be at least 1 kg'],
      validate: {
        validator: (value: number) => Number.isInteger(value),
        message: 'Quantity must be a whole number',
      },
    },
    pricePerKg: {
      type: Number,
      required: [true, 'Price per kg is required'],
      min: [0, 'Price per kg cannot be negative'],
    },
    deliveryCharge: {
      type: Number,
      required: [true, 'Delivery charge is required'],
      min: [0, 'Delivery charge cannot be negative'],
    },
    totalAmount: {
      type: Number,
      required: [true, 'Total amount is required'],
      min: [0, 'Total amount cannot be negative'],
    },
    status: {
      type: String,
      enum: {
        values: Object.values(ORDER_STATUSES),
        message: 'Invalid order status',
      },
      default: ORDER_STATUSES.pending,
      index: true,
    },
    paymentStatus: {
      type: String,
      enum: {
        values: Object.values(PAYMENT_STATUSES),
        message: 'Invalid payment status',
      },
      default: PAYMENT_STATUSES.unpaid,
      index: true,
    },
    tranId: {
      type: String,
      required: [true, 'Transaction ID is required'],
      trim: true,
      unique: true,
      index: true,
    },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
    versionKey: false,
  },
);

export type Order = InferSchemaType<typeof orderSchema> & { batchId: Types.ObjectId };
export type OrderDocument = HydratedDocument<Order>;

export const OrderModel = models.Order ?? model('Order', orderSchema);
