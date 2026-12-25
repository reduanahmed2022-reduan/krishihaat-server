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

const refundAuditSchema = new Schema(
  {
    status: {
      type: String,
      required: true,
      enum: { values: ['processing', 'completed'], message: 'Invalid refund audit status' },
    },
    amount: {
      type: Number,
      required: true,
      min: [0, 'Refund amount cannot be negative'],
    },
    currency: {
      type: String,
      required: true,
      enum: { values: ['BDT'], message: 'Refunds are only supported in BDT' },
      default: 'BDT',
    },
    reference: {
      type: String,
      required: true,
      trim: true,
    },
    completedBy: {
      type: String,
      required: true,
      trim: true,
    },
    startedAt: {
      type: Date,
      required: true,
    },
    completedAt: {
      type: Date,
    },
    // Snapshot used to recover the stock outcome if the process crashes between
    // releasing the reservation and writing the completion audit.
    reservationStateAtClaim: {
      type: String,
      required: true,
      enum: { values: ['pending', 'reserved', 'released', 'none'], message: 'Invalid reservation snapshot' },
    },
    stockDisposition: {
      type: String,
      required: true,
      enum: { values: ['pending', 'restored', 'retained', 'not_reserved'], message: 'Invalid refund stock disposition' },
      default: 'pending',
    },
    stockRestoredKg: {
      type: Number,
      required: true,
      min: [0, 'Restored kg cannot be negative'],
      default: 0,
    },
  },
  { _id: false },
);

// Durable record for VALID payments flagged as risky by the gateway. The order is
// never marked paid from this record; an admin must review it.
const paymentReviewSchema = new Schema(
  {
    status: {
      type: String,
      required: true,
      enum: { values: ['pending'], message: 'Invalid payment review status' },
    },
    tranId: { type: String, required: true, trim: true },
    valId: { type: String, required: true, trim: true },
    amount: { type: Number, required: true, min: 0 },
    currency: { type: String, required: true, default: 'BDT' },
    riskLevel: { type: String, trim: true, default: '' },
    riskTitle: { type: String, trim: true, default: '' },
    recordedAt: { type: Date, required: true },
  },
  { _id: false },
);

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
    // Inventory reservation protocol (Phase C). Undefined for legacy orders.
    // 'pending' = payment claimed but stock reservation not confirmed.
    // 'reserved' = stock decremented/reserved exactly once for this order.
    // 'released' = no stock reserved (insufficient stock/refund path).
    stockReservationState: {
      type: String,
      enum: {
        values: ['pending', 'reserved', 'released'],
        message: 'Invalid stock reservation state',
      },
    },
    // Immutable audit record written only when an admin completes a manual refund.
    refund: {
      type: refundAuditSchema,
      default: undefined,
    },
    // Durable review record for risky VALID gateway responses.
    paymentReview: {
      type: paymentReviewSchema,
      default: undefined,
    },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
    versionKey: false,
  },
);

// One external refund reference may only be recorded once across all orders.
orderSchema.index(
  { 'refund.reference': 1 },
  {
    name: 'uniq_refund_reference',
    unique: true,
    partialFilterExpression: { 'refund.reference': { $exists: true } },
  },
);

export type Order = InferSchemaType<typeof orderSchema> & { batchId: Types.ObjectId };
export type OrderDocument = HydratedDocument<Order>;

export const OrderModel = models.Order ?? model('Order', orderSchema);
