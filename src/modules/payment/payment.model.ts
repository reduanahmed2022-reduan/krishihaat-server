import {
  Schema,
  model,
  models,
  type HydratedDocument,
  type InferSchemaType,
  type Types,
} from 'mongoose';

import { PAYMENT_RECORD_STATUSES } from '../../config/constants';

const paymentSchema = new Schema(
  {
    orderId: {
      type: Schema.Types.ObjectId,
      ref: 'Order',
      required: [true, 'Order reference is required'],
      index: true,
    },
    batchId: {
      type: Schema.Types.ObjectId,
      ref: 'Batch',
      required: [true, 'Batch reference is required'],
      index: true,
    },
    tranId: {
      type: String,
      required: [true, 'Transaction ID is required'],
      trim: true,
      index: true,
    },
    valId: {
      type: String,
      trim: true,
      default: '',
    },
    amount: {
      type: Number,
      required: [true, 'Amount is required'],
      min: [0, 'Amount cannot be negative'],
    },
    currency: {
      type: String,
      required: [true, 'Currency is required'],
      trim: true,
      default: 'BDT',
    },
    status: {
      type: String,
      required: [true, 'Payment status is required'],
      enum: {
        values: Object.values(PAYMENT_RECORD_STATUSES),
        message: 'Invalid payment status',
      },
    },
    cardType: {
      type: String,
      trim: true,
      default: '',
    },
    buyerEmail: {
      type: String,
      required: [true, 'Buyer email is required'],
      trim: true,
      lowercase: true,
      index: true,
    },
    operatorEmail: {
      type: String,
      required: [true, 'Operator email is required'],
      trim: true,
      lowercase: true,
      index: true,
    },
    cropName: {
      type: String,
      required: [true, 'Crop name is required'],
      trim: true,
    },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
    versionKey: false,
  },
);

// Enforce one VALID payment record per transaction.
paymentSchema.index(
  { tranId: 1 },
  {
    name: 'uniq_valid_tranId',
    unique: true,
    partialFilterExpression: { status: PAYMENT_RECORD_STATUSES.valid },
  },
);

export type Payment = InferSchemaType<typeof paymentSchema> & {
  orderId: Types.ObjectId;
  batchId: Types.ObjectId;
};
export type PaymentDocument = HydratedDocument<Payment>;

export const PaymentModel = models.Payment ?? model('Payment', paymentSchema);
