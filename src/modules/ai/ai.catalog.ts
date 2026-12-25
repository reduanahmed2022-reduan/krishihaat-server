import { BATCH_STATUSES } from '../../config/constants';
import { BatchModel } from '../batch/batch.model';
import { CropModel } from '../crop/crop.model';

type CropLean = {
  _id: unknown;
  name: string;
  category: string;
  image: string;
  season: string;
  description: string;
  isActive: boolean;
};

type BatchLean = {
  _id: unknown;
  cropId: unknown;
  cropName: string;
  category: string;
  title: string;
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
  farmName: string;
  displayGroup?: 'homepage' | 'harvest';
};

export type ProductAvailabilityStatus = 'available_now' | 'out_of_stock' | 'upcoming' | 'unknown';

export interface BatchSnapshot {
  batchId: string;
  title: string;
  cropName: string;
  category: string;
  district: string;
  farmName: string;
  harvestDate: string;
  pricePerKg: number;
  availableKg: number;
  minOrderKg: number;
  deliveryCharge: number;
  status: string;
  isFutureHarvest: boolean;
  isOrderableNow: boolean;
}

export interface ProductCatalogEntry {
  cropId: string | null;
  productName: string;
  category: string;
  image: string;
  season: string;
  description: string;
  isActive: boolean;
  status: ProductAvailabilityStatus;
  orderableNow: boolean;
  upcoming: boolean;
  totalAvailableKg: number;
  orderableBatchCount: number;
  upcomingBatchCount: number;
  minPricePerKg: number | null;
  maxPricePerKg: number | null;
  priceUnit: 'kg';
  stockUnit: 'kg';
  minOrderKg: number | null;
  nextHarvestDate: string | null;
  batches: BatchSnapshot[];
  note?: string;
}

export interface CatalogSummary {
  generatedAt: string;
  totalProducts: number;
  availableNowCount: number;
  outOfStockCount: number;
  upcomingCount: number;
  unknownCount: number;
}

export interface CatalogPagination {
  total: number;
  offset: number;
  limit: number;
  returned: number;
  hasMore: boolean;
  nextOffset: number | null;
}

function asId(value: unknown): string {
  return String((value as { toString?: () => string })?.toString?.() ?? value);
}

function isoDate(value: Date | string | unknown): string {
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  const d = new Date(String(value));
  return Number.isNaN(d.getTime()) ? String(value) : d.toISOString().slice(0, 10);
}

function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9\u0980-\u09ff\s]/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenize(query: string): string[] {
  return Array.from(new Set(normalizeText(query).split(' ').map((t) => t.trim()).filter((t) => t.length >= 2))).slice(0, 8);
}

const PRODUCT_IDENTITY_ALIASES: Array<{ alias: string; canonical: string }> = [
  { alias: 'রুই মাছ', canonical: 'Rui Fish' },
  { alias: 'রুই', canonical: 'Rui Fish' },
  { alias: 'ইলিশ মাছ', canonical: 'Hilsa Fish' },
  { alias: 'ইলিশ', canonical: 'Hilsa Fish' },
];

const PRODUCT_IDENTITY_ALIASES_NORMALIZED = PRODUCT_IDENTITY_ALIASES
  .map((entry) => ({ alias: normalizeText(entry.alias), canonical: entry.canonical }))
  .filter((entry) => entry.alias.length > 0)
  .sort((a, b) => b.alias.length - a.alias.length);

function hasPhrase(haystack: string, phrase: string): boolean {
  if (!phrase) return false;
  if (haystack === phrase) return true;
  if (haystack.startsWith(phrase + ' ')) return true;
  if (haystack.endsWith(' ' + phrase)) return true;
  return haystack.includes(' ' + phrase + ' ');
}

function resolveProductAlias(query: string): string | null {
  const q = normalizeText(query);
  if (!q) return null;
  for (const entry of PRODUCT_IDENTITY_ALIASES_NORMALIZED) {
    if (hasPhrase(q, entry.alias)) return entry.canonical;
  }
  return null;
}

function resolveCanonicalCatalogName(query: string, catalog: ProductCatalogEntry[]): string | null {
  const canonical = resolveProductAlias(query);
  if (!canonical) return null;
  const canonicalNorm = normalizeText(canonical);
  const exists = catalog.some((e) => e.isActive && normalizeText(e.productName) === canonicalNorm);
  return exists ? canonical : null;
}

function matchesQuery(entry: ProductCatalogEntry, query: string): boolean {
  const q = normalizeText(query);
  if (!q) return true;
  const hay = normalizeText(`${entry.productName} ${entry.category} ${entry.description} ${entry.season} ${entry.batches.map((b) => `${b.title} ${b.district} ${b.farmName}`).join(' ')}`);
  if (hay.includes(q)) return true;
  const tokens = tokenize(query);
  return tokens.length > 0 && tokens.every((t) => hay.includes(t));
}

function toBatchSnapshot(batch: BatchLean, now: Date, isActiveCrop: boolean): BatchSnapshot {
  const harvestDate = batch.harvestDate instanceof Date ? batch.harvestDate : new Date(String(batch.harvestDate));
  const isFutureHarvest = harvestDate.getTime() > now.getTime();
  const isOrderableNow = isActiveCrop && batch.status === BATCH_STATUSES.open && batch.availableKg > 0;
  return {
    batchId: asId(batch._id),
    title: batch.title,
    cropName: batch.cropName,
    category: batch.category,
    district: batch.district,
    farmName: batch.farmName,
    harvestDate: isoDate(harvestDate),
    pricePerKg: batch.pricePerKg,
    availableKg: batch.availableKg,
    minOrderKg: batch.minOrderKg,
    deliveryCharge: batch.deliveryCharge,
    status: batch.status,
    isFutureHarvest,
    isOrderableNow,
  };
}

function buildEntry(params: {
  crop: CropLean | null;
  productName: string;
  category: string;
  image: string;
  season: string;
  description: string;
  isActive: boolean;
  batches: BatchLean[];
  now: Date;
}): ProductCatalogEntry {
  const { crop, productName, category, image, season, description, isActive, batches, now } = params;
  const snapshots = batches
    .map((b) => toBatchSnapshot(b, now, isActive))
    .sort((a, b) => {
      if (a.isOrderableNow !== b.isOrderableNow) return a.isOrderableNow ? -1 : 1;
      if (a.isFutureHarvest !== b.isFutureHarvest) return a.isFutureHarvest ? 1 : -1;
      return a.harvestDate.localeCompare(b.harvestDate);
    });

  const orderable = snapshots.filter((b) => b.isOrderableNow);
  const upcoming = snapshots.filter((b) => b.isFutureHarvest && b.status === BATCH_STATUSES.open);

  // Deduplicate by batchId when aggregating stock (defensive).
  const seen = new Set<string>();
  let totalAvailableKg = 0;
  for (const b of orderable) {
    if (seen.has(b.batchId)) continue;
    seen.add(b.batchId);
    totalAvailableKg += b.availableKg;
  }

  const prices = orderable.map((b) => b.pricePerKg).filter((n) => Number.isFinite(n));
  const minOrderCandidates = orderable.map((b) => b.minOrderKg).filter((n) => Number.isFinite(n));
  const nextHarvestDate = [...upcoming].sort((a, b) => a.harvestDate.localeCompare(b.harvestDate))[0]?.harvestDate
    ?? [...orderable].sort((a, b) => a.harvestDate.localeCompare(b.harvestDate))[0]?.harvestDate
    ?? null;

  const orderableNow = isActive && orderable.length > 0;
  const hasUpcoming = upcoming.length > 0;
  const finalStatus: ProductAvailabilityStatus = !isActive
    ? 'out_of_stock'
    : orderableNow
      ? 'available_now'
      : hasUpcoming
        ? 'upcoming'
        : 'out_of_stock';

  return {
    cropId: crop ? asId(crop._id) : null,
    productName,
    category,
    image,
    season,
    description,
    isActive,
    status: finalStatus,
    orderableNow,
    upcoming: hasUpcoming,
    totalAvailableKg,
    orderableBatchCount: orderable.length,
    upcomingBatchCount: upcoming.length,
    minPricePerKg: prices.length ? Math.min(...prices) : null,
    maxPricePerKg: prices.length ? Math.max(...prices) : null,
    priceUnit: 'kg',
    stockUnit: 'kg',
    minOrderKg: minOrderCandidates.length ? Math.min(...minOrderCandidates) : null,
    nextHarvestDate,
    batches: snapshots.slice(0, 10),
    note: !isActive ? 'This product is currently inactive.' : undefined,
  };
}

export async function loadProductCatalog(now = new Date()): Promise<ProductCatalogEntry[]> {
  const [crops, batches] = await Promise.all([
    CropModel.find({}).select('name category image season description isActive').lean<CropLean[]>(),
    BatchModel.find({})
      .select('cropId cropName category title image district harvestDate totalKg availableKg pricePerKg minOrderKg deliveryCharge status operatorName farmName displayGroup')
      .lean<BatchLean[]>(),
  ]);

  const batchesByCropId = new Map<string, BatchLean[]>();
  const batchesByName = new Map<string, BatchLean[]>();
  for (const b of batches) {
    const cropId = asId(b.cropId);
    if (!batchesByCropId.has(cropId)) batchesByCropId.set(cropId, []);
    batchesByCropId.get(cropId)!.push(b);
    const nameKey = normalizeText(b.cropName);
    if (!batchesByName.has(nameKey)) batchesByName.set(nameKey, []);
    batchesByName.get(nameKey)!.push(b);
  }

  const entries: ProductCatalogEntry[] = crops.map((crop) => {
    const cropId = asId(crop._id);
    const byId = batchesByCropId.get(cropId) ?? [];
    const byName = batchesByName.get(normalizeText(crop.name)) ?? [];
    const merged = new Map<string, BatchLean>();
    for (const b of [...byId, ...byName]) merged.set(asId(b._id), b);
    return buildEntry({
      crop,
      productName: crop.name,
      category: crop.category,
      image: crop.image,
      season: crop.season,
      description: crop.description,
      isActive: Boolean(crop.isActive),
      batches: Array.from(merged.values()),
      now,
    });
  });

  // Include orphan batches (no matching crop record) as defensive entries.
  const knownCropIds = new Set(crops.map((c) => asId(c._id)));
  const knownNames = new Set(crops.map((c) => normalizeText(c.name)));
  const orphanGroups = new Map<string, BatchLean[]>();
  for (const b of batches) {
    const cid = asId(b.cropId);
    const n = normalizeText(b.cropName);
    if (knownCropIds.has(cid) || knownNames.has(n)) continue;
    if (!orphanGroups.has(n)) orphanGroups.set(n, []);
    orphanGroups.get(n)!.push(b);
  }
  for (const [, group] of orphanGroups) {
    const first = group[0];
    entries.push(buildEntry({
      crop: null,
      productName: first.cropName,
      category: first.category,
      image: first.image,
      season: '',
      description: '',
      isActive: true,
      batches: group,
      now,
    }));
  }

  return entries.sort((a, b) => {
    const rank = (s: ProductAvailabilityStatus) => (s === 'available_now' ? 0 : s === 'upcoming' ? 1 : s === 'out_of_stock' ? 2 : 3);
    return rank(a.status) - rank(b.status) || a.productName.localeCompare(b.productName);
  });
}

function summarize(entries: ProductCatalogEntry[]): CatalogSummary {
  return {
    generatedAt: new Date().toISOString(),
    totalProducts: entries.length,
    availableNowCount: entries.filter((e) => e.status === 'available_now').length,
    outOfStockCount: entries.filter((e) => e.status === 'out_of_stock').length,
    upcomingCount: entries.filter((e) => e.status === 'upcoming').length,
    unknownCount: entries.filter((e) => e.status === 'unknown').length,
  };
}

const MAX_LIST_LIMIT = 100;

function clampListLimit(limit: number, fallback: number): number {
  if (!Number.isFinite(limit)) return fallback;
  return Math.max(1, Math.min(Math.floor(limit), MAX_LIST_LIMIT));
}

function clampOffset(offset: number): number {
  if (!Number.isFinite(offset)) return 0;
  return Math.max(0, Math.floor(offset));
}

function paginateEntries(entries: ProductCatalogEntry[], limit: number, offset: number): { products: ProductCatalogEntry[]; pagination: CatalogPagination } {
  const safeLimit = clampListLimit(limit, 20);
  const safeOffset = clampOffset(offset);
  const products = entries.slice(safeOffset, safeOffset + safeLimit);
  const nextOffset = safeOffset + products.length < entries.length ? safeOffset + products.length : null;
  return {
    products,
    pagination: {
      total: entries.length,
      offset: safeOffset,
      limit: safeLimit,
      returned: products.length,
      hasMore: nextOffset !== null,
      nextOffset,
    },
  };
}

function toCompactEntry(entry: ProductCatalogEntry): ProductCatalogEntry {
  const representative = entry.batches.find((b) => b.isOrderableNow) ?? entry.batches.find((b) => b.isFutureHarvest) ?? entry.batches[0];
  return { ...entry, batches: representative ? [representative] : [] };
}

function maybeCompact(entries: ProductCatalogEntry[], compact: boolean): ProductCatalogEntry[] {
  return compact ? entries.map(toCompactEntry) : entries;
}

export type ProductListResult = { summary: CatalogSummary; products: ProductCatalogEntry[]; pagination: CatalogPagination };

export async function searchProducts(query: string, limit = 10, offset = 0, compact = false): Promise<ProductListResult> {
  const catalog = await loadProductCatalog();
  const filtered = catalog.filter((e) => e.isActive && matchesQuery(e, query));
  const page = paginateEntries(filtered, limit, offset);
  return { summary: summarize(catalog.filter((e) => e.isActive)), products: maybeCompact(page.products, compact), pagination: page.pagination };
}

export async function getAllProductAvailability(limit = 50, offset = 0, compact = false): Promise<ProductListResult> {
  const catalog = (await loadProductCatalog()).filter((e) => e.isActive);
  const page = paginateEntries(catalog, limit, offset);
  return { summary: summarize(catalog), products: maybeCompact(page.products, compact), pagination: page.pagination };
}

export async function getAvailableProducts(query = '', limit = 20, offset = 0, compact = false): Promise<ProductListResult> {
  const catalog = await loadProductCatalog();
  const filtered = catalog.filter((e) => e.isActive && e.orderableNow && matchesQuery(e, query));
  const page = paginateEntries(filtered, limit, offset);
  return { summary: summarize(catalog.filter((e) => e.isActive)), products: maybeCompact(page.products, compact), pagination: page.pagination };
}

export async function getOutOfStockProducts(query = '', limit = 20, offset = 0, compact = false): Promise<ProductListResult> {
  const catalog = await loadProductCatalog();
  const filtered = catalog.filter((e) => e.isActive && e.status === 'out_of_stock' && matchesQuery(e, query));
  const page = paginateEntries(filtered, limit, offset);
  return { summary: summarize(catalog.filter((e) => e.isActive)), products: maybeCompact(page.products, compact), pagination: page.pagination };
}

export async function getUpcomingProducts(query = '', limit = 20, offset = 0, compact = false): Promise<ProductListResult> {
  const catalog = await loadProductCatalog();
  const filtered = catalog.filter((e) => e.isActive && e.upcoming && matchesQuery(e, query));
  const page = paginateEntries(filtered, limit, offset);
  return { summary: summarize(catalog.filter((e) => e.isActive)), products: maybeCompact(page.products, compact), pagination: page.pagination };
}

export async function getProductDetails(query: string): Promise<ProductCatalogEntry | null> {
  const catalog = await loadProductCatalog();
  const canonical = resolveCanonicalCatalogName(query, catalog);
  const effectiveQuery = canonical ?? query;
  const q = normalizeText(effectiveQuery);
  const tokens = tokenize(effectiveQuery);
  if (!q || tokens.length === 0) return null;

  const scored = catalog
    .filter((e) => e.isActive)
    .map((e) => {
      const nameHay = normalizeText(`${e.productName} ${e.batches.map((b) => b.title).join(' ')}`);
      const allHay = normalizeText(`${e.productName} ${e.category} ${e.description} ${e.season} ${e.batches.map((b) => `${b.title} ${b.district} ${b.farmName}`).join(' ')}`);
      const nameOnlyHay = normalizeText(e.productName);

      // All meaningful query tokens must match somewhere in product fields (AND),
      // and at least one token must anchor to product identity (name/title), not category-only.
      const allTokensMatch = tokens.every((t) => allHay.includes(t));
      const hasIdentityAnchor = tokens.some((t) => nameHay.includes(t));
      if (!allTokensMatch || !hasIdentityAnchor) return { e, score: 0 };

      let score = 0;
      if (nameOnlyHay === q) score += 200;
      if (nameHay === q || allHay === q) score += 120;
      if (nameOnlyHay.includes(q)) score += 80;
      if (nameHay.includes(q)) score += 60;
      if (allHay.includes(q)) score += 20;
      for (const t of tokens) {
        if (nameOnlyHay.includes(t)) score += 8;
        else if (nameHay.includes(t)) score += 5;
        else if (allHay.includes(t)) score += 1;
      }
      // Penalize category-only reliance: category can contribute only when identity anchor exists (already enforced).
      return { e, score };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || a.e.productName.localeCompare(b.e.productName));

  return scored[0]?.e ?? null;
}

export async function getProductLiveStock(query: string): Promise<{
  productName: string;
  status: ProductAvailabilityStatus;
  totalAvailableKg: number;
  stockUnit: 'kg';
  minOrderKg: number | null;
  orderableBatchCount: number;
  batches: Array<Pick<BatchSnapshot, 'batchId' | 'title' | 'harvestDate' | 'availableKg' | 'minOrderKg' | 'pricePerKg' | 'district' | 'farmName' | 'isOrderableNow' | 'isFutureHarvest'>>;
} | { unknown: true; message: string }> {
  const entry = await getProductDetails(query);
  if (!entry) return { unknown: true, message: `No product matching "${query}" was found in the KrishiHaat catalog.` };
  return {
    productName: entry.productName,
    status: entry.status,
    totalAvailableKg: entry.totalAvailableKg,
    stockUnit: 'kg',
    minOrderKg: entry.minOrderKg,
    orderableBatchCount: entry.orderableBatchCount,
    batches: entry.batches.map((b) => ({
      batchId: b.batchId,
      title: b.title,
      harvestDate: b.harvestDate,
      availableKg: b.availableKg,
      minOrderKg: b.minOrderKg,
      pricePerKg: b.pricePerKg,
      district: b.district,
      farmName: b.farmName,
      isOrderableNow: b.isOrderableNow,
      isFutureHarvest: b.isFutureHarvest,
    })),
  };
}

export async function getProductPrice(query: string, quantityKg?: number): Promise<{
  productName: string;
  status: ProductAvailabilityStatus;
  pricePerKg: number | null;
  minPricePerKg: number | null;
  maxPricePerKg: number | null;
  priceUnit: 'kg';
  minOrderKg: number | null;
  deliveryCharge: number | null;
  estimatedProductCost: number | null;
  estimatedTotalWithDelivery: number | null;
  quantityKg: number | null;
  note: string;
} | { unknown: true; message: string }> {
  const entry = await getProductDetails(query);
  if (!entry) return { unknown: true, message: `No product matching "${query}" was found in the KrishiHaat catalog.` };
  const best = entry.batches.find((b) => b.isOrderableNow) ?? entry.batches[0] ?? null;
  const qty = typeof quantityKg === 'number' && Number.isFinite(quantityKg) && quantityKg > 0 ? quantityKg : null;
  const estimatedProductCost = best && qty ? best.pricePerKg * qty : null;
  const estimatedTotalWithDelivery = best && qty ? best.pricePerKg * qty + best.deliveryCharge : null;
  return {
    productName: entry.productName,
    status: entry.status,
    pricePerKg: best?.pricePerKg ?? null,
    minPricePerKg: entry.minPricePerKg,
    maxPricePerKg: entry.maxPricePerKg,
    priceUnit: 'kg',
    minOrderKg: best?.minOrderKg ?? entry.minOrderKg,
    deliveryCharge: best?.deliveryCharge ?? null,
    estimatedProductCost,
    estimatedTotalWithDelivery,
    quantityKg: qty,
    note: !best
      ? 'No batch price is available for this product right now.'
      : entry.minPricePerKg !== entry.maxPricePerKg
        ? 'Price varies by batch; shown price is from the currently most relevant batch.'
        : 'Price shown from current batch data.',
  };
}
