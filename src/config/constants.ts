export const ROLES = {
  user: 'user',
  operator: 'operator',
  admin: 'admin',
} as const;

export type Role = (typeof ROLES)[keyof typeof ROLES];

export const CROP_CATEGORIES = [
  'Fruit',
  'Vegetable',
  'Rice & Grain',
  'Fish',
  'Honey & Dairy',
  'Spice',
] as const;

export type CropCategory = (typeof CROP_CATEGORIES)[number];

export const BATCH_STATUSES = {
  open: 'open',
  dispatched: 'dispatched',
  delivered: 'delivered',
  cancelled: 'cancelled',
} as const;

export type BatchStatus = (typeof BATCH_STATUSES)[keyof typeof BATCH_STATUSES];

export const ORDER_STATUSES = {
  pending: 'pending',
  confirmed: 'confirmed',
  dispatched: 'dispatched',
  delivered: 'delivered',
  failed: 'failed',
  cancelled: 'cancelled',
} as const;

export type OrderStatus = (typeof ORDER_STATUSES)[keyof typeof ORDER_STATUSES];

export const PAYMENT_STATUSES = {
  unpaid: 'unpaid',
  paid: 'paid',
  refundPending: 'refund_pending',
  refunded: 'refunded',
} as const;

export type PaymentStatus = (typeof PAYMENT_STATUSES)[keyof typeof PAYMENT_STATUSES];

export const PAYMENT_RECORD_STATUSES = {
  valid: 'VALID',
  failed: 'FAILED',
  cancelled: 'CANCELLED',
} as const;

export type PaymentRecordStatus =
  (typeof PAYMENT_RECORD_STATUSES)[keyof typeof PAYMENT_RECORD_STATUSES];

export const BATCH_SORT_OPTIONS = {
  priceAsc: 'price-asc',
  priceDesc: 'price-desc',
  harvestAsc: 'harvest-asc',
  newest: 'newest',
} as const;

export type BatchSortOption = (typeof BATCH_SORT_OPTIONS)[keyof typeof BATCH_SORT_OPTIONS];

export const DISPLAY_GROUPS = {
  homepage: 'homepage',
  harvest: 'harvest',
} as const;

export type DisplayGroup = (typeof DISPLAY_GROUPS)[keyof typeof DISPLAY_GROUPS];

export const DEFAULT_PAGE_SIZE = 9;
export const HOME_BATCH_LIMIT = 6;

