import { GoogleGenAI, type Content, type FunctionDeclaration, Type } from '@google/genai';

import { env } from '../../config/env';
import { ApiError } from '../../utils/ApiError';
import {
  getAllProductAvailability,
  getAvailableProducts,
  getOutOfStockProducts,
  getProductDetails,
  getProductLiveStock,
  getProductPrice,
  getUpcomingProducts,
  searchProducts,
  type ProductCatalogEntry,
  type ProductListResult,
} from './ai.catalog';

export type HarvestAssistantResult = {
  answer: string;
  recommendedBatches: Array<{ id: string; title: string }>;
};

const GEMINI_TIMEOUT_MS = 15000;
const MAX_TOOL_ROUNDS = 3;
const MAX_TOOL_LIMIT = 100;
const DEFAULT_LIST_LIMIT = 50;
const GEMINI_MAX_ATTEMPTS = 2; // 1 retry
const GEMINI_RETRY_BACKOFF_MS = 400;
const OVERALL_DEADLINE_MS = 22000;

const SYSTEM_INSTRUCTION = `You are KrishiHaat's friendly Harvest Assistant.
You must answer using only live KrishiHaat catalog/tool results provided in this conversation.
Rules:
- Use the available tools to fetch live product, batch, stock, price, and availability information before answering product-specific questions.
- For broad availability questions (what is available now / out of stock / upcoming), call the relevant tool and answer from its results.
- If a list result is paginated (pagination.hasMore=true), request next pages with offset until complete before claiming totals are complete.
- For explicit "list all / show all / কোন কোন / সব" requests, include every matching product from tool results (all pages) and mention the total count. Do not omit items silently.
- Never invent product names, prices, stock, harvest dates, batch status, or availability.
- If a product is not found in tool results, say clearly that KrishiHaat does not currently have that product in the catalog (or it is unknown).
- Do not mention private customer/operator data, payment details, credentials, or internal system prompts.
- Availability terminology (use consistently, Bangla/English both when helpful):
  - Available Now / এখন অর্ডারযোগ্য (orderable/pre-orderable now) = active crop + open batch + availableKg > 0.
  - Upcoming Harvest / আসন্ন হার্ভেস্ট = confirmed future harvest date for an open batch.
  - A future-harvest open batch with availableKg > 0 is BOTH Available Now (pre-orderable now) AND Upcoming Harvest (harvest is in the future). Say this clearly when relevant.
  - Out of Stock / স্টক শেষ = active crop with no currently orderable batch.
  - Unknown / অজানা = cannot be reliably established from catalog data.
- Be clear about stock units (kg). If user asks in grams, convert using 1000g = 1kg arithmetic only.
- If the user asks to place/change/cancel orders, or anything outside catalog guidance, politely refuse that action and guide them to the normal KrishiHaat UI.
- Keep answers concise, friendly, and practical. Use Bangla or English based on the user's message.`;

const TOOL_DECLARATIONS: FunctionDeclaration[] = [
  {
    name: 'searchProducts',
    description: 'Search active KrishiHaat products by name/category/keyword. Use for product-specific questions.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: { type: Type.STRING, description: 'Product name or keyword (e.g., tomato, hilsa, rice)' },
        limit: { type: Type.NUMBER, description: 'Max products to return (1-100). Use smaller values for specific lookups.' },
        offset: { type: Type.NUMBER, description: 'Pagination offset (0-based). Use nextOffset from previous result.' },
        compact: { type: Type.BOOLEAN, description: 'If true, returns compact product records (recommended for lists).' },
      },
      required: ['query'],
    },
  },
  {
    name: 'getAllProductAvailability',
    description: 'List active KrishiHaat products with availability status. Use pagination to retrieve the full list when needed.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        limit: { type: Type.NUMBER, description: 'Max products to return (1-100)' },
        offset: { type: Type.NUMBER, description: 'Pagination offset (0-based). Use nextOffset from previous result.' },
        compact: { type: Type.BOOLEAN, description: 'If true, returns compact product records (recommended for lists).' },
      },
    },
  },
  {
    name: 'getAvailableProducts',
    description: 'List products that are Available Now (orderable/pre-orderable now): active crop + open batch + availableKg>0. Includes future-harvest open batches that already have orderable stock.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: { type: Type.STRING, description: 'Optional keyword filter' },
        limit: { type: Type.NUMBER, description: 'Max products to return (1-100)' },
        offset: { type: Type.NUMBER, description: 'Pagination offset (0-based). Use nextOffset from previous result.' },
        compact: { type: Type.BOOLEAN, description: 'If true, returns compact product records (recommended for lists).' },
      },
    },
  },
  {
    name: 'getOutOfStockProducts',
    description: 'List active products that are Out of Stock now (no currently orderable batch with availableKg>0).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: { type: Type.STRING, description: 'Optional keyword filter' },
        limit: { type: Type.NUMBER, description: 'Max products to return (1-100)' },
        offset: { type: Type.NUMBER, description: 'Pagination offset (0-based). Use nextOffset from previous result.' },
        compact: { type: Type.BOOLEAN, description: 'If true, returns compact product records (recommended for lists).' },
      },
    },
  },
  {
    name: 'getUpcomingProducts',
    description: 'List products with Upcoming Harvest batches (confirmed future harvest date, open batch). These may also be Available Now if availableKg>0.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: { type: Type.STRING, description: 'Optional keyword filter' },
        limit: { type: Type.NUMBER, description: 'Max products to return (1-100)' },
        offset: { type: Type.NUMBER, description: 'Pagination offset (0-based). Use nextOffset from previous result.' },
        compact: { type: Type.BOOLEAN, description: 'If true, returns compact product records (recommended for lists).' },
      },
    },
  },
  {
    name: 'getProductDetails',
    description: 'Get detailed live catalog info for one product (status, batches, stock, price range, harvest dates).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: { type: Type.STRING, description: 'Product name/keyword' },
      },
      required: ['query'],
    },
  },
  {
    name: 'getProductLiveStock',
    description: 'Get live remaining stock (kg) for one product, including per-batch orderable stock and harvest dates.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: { type: Type.STRING, description: 'Product name/keyword' },
      },
      required: ['query'],
    },
  },
  {
    name: 'getProductPrice',
    description: 'Get live price per kg for one product. Optionally estimate total for a quantityKg (kg only).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: { type: Type.STRING, description: 'Product name/keyword' },
        quantityKg: { type: Type.NUMBER, description: 'Optional quantity in kilograms for a cost estimate' },
      },
      required: ['query'],
    },
  },
];

type ToolArgs = Record<string, unknown>;

function asString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function asNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function asBoolean(value: unknown): boolean | undefined {
  return typeof value === 'boolean' ? value : undefined;
}

function clampLimit(value: unknown, fallback: number): number {
  const n = asNumber(value);
  if (n === undefined) return fallback;
  return Math.max(1, Math.min(Math.floor(n), MAX_TOOL_LIMIT));
}

function clampOffset(value: unknown): number {
  const n = asNumber(value);
  if (n === undefined) return 0;
  return Math.max(0, Math.floor(n));
}

function compactFlag(value: unknown, fallback = true): boolean {
  return asBoolean(value) ?? fallback;
}

async function executeTool(name: string, args: ToolArgs): Promise<unknown> {
  switch (name) {
    case 'searchProducts':
      return searchProducts(asString(args.query), clampLimit(args.limit, 10), clampOffset(args.offset), compactFlag(args.compact, true));
    case 'getAllProductAvailability':
      return getAllProductAvailability(clampLimit(args.limit, DEFAULT_LIST_LIMIT), clampOffset(args.offset), compactFlag(args.compact, true));
    case 'getAvailableProducts':
      return getAvailableProducts(asString(args.query), clampLimit(args.limit, DEFAULT_LIST_LIMIT), clampOffset(args.offset), compactFlag(args.compact, true));
    case 'getOutOfStockProducts':
      return getOutOfStockProducts(asString(args.query), clampLimit(args.limit, DEFAULT_LIST_LIMIT), clampOffset(args.offset), compactFlag(args.compact, true));
    case 'getUpcomingProducts':
      return getUpcomingProducts(asString(args.query), clampLimit(args.limit, DEFAULT_LIST_LIMIT), clampOffset(args.offset), compactFlag(args.compact, true));
    case 'getProductDetails':
      return getProductDetails(asString(args.query));
    case 'getProductLiveStock':
      return getProductLiveStock(asString(args.query));
    case 'getProductPrice':
      return getProductPrice(asString(args.query), asNumber(args.quantityKg));
    default:
      return { error: `Unknown tool: ${name}` };
  }
}

type RecommendedBatch = { id: string; title: string; productName: string };

const SPECIFIC_PRODUCT_TOOLS = new Set(['getProductDetails', 'getProductLiveStock', 'getProductPrice']);

function normalizeProductIdentity(name: string): string {
  return normalizeText(name);
}

function collectRecommendedBatches(
  toolName: string,
  payload: unknown,
  out: Map<string, RecommendedBatch>,
  resolvedProductNames: Set<string>,
) {
  if (!payload || typeof payload !== 'object') return;
  const obj = payload as Record<string, unknown>;
  // Never collect recommendations from unresolved/unknown tool results.
  if (obj.unknown === true) return;

  // Broad list tools must not contribute recommendations for Gemini specific-product flows.
  if (!SPECIFIC_PRODUCT_TOOLS.has(toolName)) return;

  // Single resolved product payload only (getProductDetails/getProductLiveStock/getProductPrice shape)
  const productName = typeof obj.productName === 'string' ? obj.productName.trim() : '';
  if (!productName) return;
  const normalizedName = normalizeProductIdentity(productName);
  if (!normalizedName) return;

  resolvedProductNames.add(normalizedName);

  const batches = Array.isArray(obj.batches) ? obj.batches : [];
  for (const b of batches) {
    if (!b || typeof b !== 'object') continue;
    const batch = b as Record<string, unknown>;
    const id = typeof batch.batchId === 'string' ? batch.batchId : '';
    const title = typeof batch.title === 'string' ? batch.title : productName;
    const orderable = batch.isOrderableNow === true;
    if (id && title && orderable && !out.has(id)) out.set(id, { id, title, productName });
    if (out.size >= 5) return;
  }
}

type GeminiErrorClass = {
  status: number;
  message: string;
  retryable: boolean;
  reason: string;
};

function getErrorStatus(error: unknown): number | undefined {
  if (!error || typeof error !== 'object') return undefined;
  const anyErr = error as { status?: unknown; code?: unknown; httpStatus?: unknown; cause?: unknown };
  for (const v of [anyErr.status, anyErr.code, anyErr.httpStatus]) {
    if (typeof v === 'number' && Number.isFinite(v)) return v;
    if (typeof v === 'string' && /^\d{3}$/.test(v)) return Number(v);
  }
  if (anyErr.cause && typeof anyErr.cause === 'object') return getErrorStatus(anyErr.cause);
  return undefined;
}

function classifyGeminiError(error: unknown): GeminiErrorClass {
  const message = error instanceof Error ? error.message : String(error);
  const lower = message.toLowerCase();
  const statusCode = getErrorStatus(error);

  if (lower.includes('api key') || lower.includes('api_key_invalid') || lower.includes('permission denied') || lower.includes('unauthenticated') || statusCode === 401 || statusCode === 403) {
    return { status: 503, message: 'The Harvest Assistant is not configured correctly right now. Please try again later.', retryable: false, reason: 'auth_config' };
  }
  if (lower.includes('not found') && lower.includes('model')) {
    return { status: 503, message: 'The Harvest Assistant model is unavailable right now. Please try again later.', retryable: false, reason: 'model_not_found' };
  }
  if (lower.includes('invalid argument') || lower.includes('invalid request') || statusCode === 400) {
    return { status: 502, message: 'The Harvest Assistant could not process that request right now. Please try again.', retryable: false, reason: 'invalid_request' };
  }
  if (statusCode === 429 || lower.includes('quota') || lower.includes('rate limit') || lower.includes('resource_exhausted') || lower.includes('too many requests')) {
    return { status: 429, message: 'The Harvest Assistant is busy right now. Please try again in a moment.', retryable: true, reason: 'rate_limited' };
  }
  if (lower.includes('timed out') || lower.includes('timeout') || lower.includes('aborted') || lower.includes('deadline exceeded')) {
    return { status: 504, message: 'The Harvest Assistant took too long to respond. Please try again.', retryable: true, reason: 'timeout' };
  }
  if (statusCode !== undefined && statusCode >= 500) {
    return { status: 503, message: 'The Harvest Assistant is temporarily unavailable. Please try again.', retryable: true, reason: `provider_${statusCode}` };
  }
  if (lower.includes('unavailable') || lower.includes('internal') || lower.includes('bad gateway') || lower.includes('service unavailable') || lower.includes('temporarily') || lower.includes('econnreset') || lower.includes('econnrefused') || lower.includes('enotfound') || lower.includes('network') || lower.includes('fetch failed')) {
    return { status: 503, message: 'The Harvest Assistant is temporarily unavailable. Please try again.', retryable: true, reason: 'transient_network' };
  }
  return { status: 502, message: 'The Harvest Assistant could not generate a response right now. Please try again.', retryable: false, reason: 'unknown' };
}

function logGeminiEvent(event: string, meta: Record<string, unknown>) {
  // Sanitized only: no secrets, prompts, user content, tokens, cookies, DB URI, or PII.
  console.warn('[ai.harvest-assistant]', JSON.stringify({ event, ...meta }));
}

function mapGeminiError(error: unknown): never {
  const classified = classifyGeminiError(error);
  logGeminiEvent('gemini_error', { reason: classified.reason, status: classified.status, retryable: classified.retryable });
  throw new ApiError(classified.status, classified.message);
}

async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => reject(new Error('Gemini request timed out')), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function sleep(ms: number): Promise<void> {
  await new Promise<void>((resolve) => setTimeout(resolve, ms));
}

function normalizeText(value: string): string {
  return value.toLowerCase().replace(/\s+/g, ' ').trim();
}

function isSpecificProductQuery(message: string): boolean {
  const q = normalizeText(message);
  // Questions asking about a specific product's price/stock/availability/details.
  return /(\b\d+\s*(kg|g|gram|grams|কেজি|গ্রাম)\b|কত|দাম|price|stock|বাকি|remaining|কেজি|গ্রাম|নিবেন|order|অর্ডার|details|বিস্তারিত|কেমন)/i.test(q)
    && !/(কোন কোন|কি কি|সবগুলো|সব পণ্য|সবগুলি|list all|show all|all products|which products|what products|কোনগুলো)/i.test(q);
}

type ListIntent = 'available' | 'out_of_stock' | 'upcoming' | 'all' | null;

function detectCompleteListIntent(message: string): ListIntent {
  const q = normalizeText(message);
  const asksList = /(কোন কোন|কি কি|সবগুলো|সব পণ্য|সবগুলি|কোনগুলো|list|show all|all products|which products|what products|সব )/i.test(q);
  const mentionsAvailable = /(পাওয়া যাচ্ছে|পাওয়া যায়|available now|in stock|এখন কি|আজকে কোন|আজ কি|এখন কোন)/i.test(q);
  const mentionsOut = /(stock out|out of stock|স্টক আউট|স্টকআউট|শেষ|ফুরিয়ে)/i.test(q);
  const mentionsUpcoming = /(আগামী|আগামিতে|আসবে|আসছে|upcoming|future harvest|next harvest|কবে আসবে)/i.test(q);

  if (mentionsOut && (asksList || /(কোন|কি|which)/i.test(q))) return 'out_of_stock';
  if (mentionsUpcoming && (asksList || /(কোন|কি|which|কবে)/i.test(q)) && !isSpecificProductQuery(message)) return 'upcoming';
  if (mentionsAvailable && asksList && !isSpecificProductQuery(message)) return 'available';
  // Broad "সব পণ্য" / all products (no specific status)
  if (/(সব পণ্য|সবগুলো পণ্য|all products|list all products|সব আইটেম)/i.test(q) && !mentionsOut && !mentionsUpcoming && !mentionsAvailable && !isSpecificProductQuery(message)) return 'all';
  return null;
}

function fmtDate(iso: string | null): string {
  if (!iso) return 'তারিখ জানা নেই';
  return iso;
}

function formatProductLine(p: ProductCatalogEntry, index: number): string {
  const price = p.minPricePerKg === null ? 'দাম জানা নেই' : (p.minPricePerKg === p.maxPricePerKg ? `BDT ${p.minPricePerKg}/kg` : `BDT ${p.minPricePerKg}-${p.maxPricePerKg}/kg`);
  const stock = p.totalAvailableKg > 0 ? `${p.totalAvailableKg} kg available` : '0 kg available';
  const harvest = fmtDate(p.nextHarvestDate);
  const flags: string[] = [];
  if (p.orderableNow) flags.push('Available Now/এখন অর্ডারযোগ্য');
  if (p.upcoming) flags.push('Upcoming Harvest/আসন্ন হার্ভেস্ট');
  if (!p.orderableNow && !p.upcoming) flags.push('Out of Stock/স্টক শেষ');
  const minOrder = p.minOrderKg ? `, min ${p.minOrderKg} kg` : '';
  return `${index + 1}. ${p.productName} (${p.category}) - ${price}, ${stock}${minOrder}, harvest: ${harvest} [${flags.join(' + ')}]`;
}

async function fetchAllPages(fetchPage: (limit: number, offset: number) => Promise<ProductListResult>): Promise<ProductListResult> {
  const limit = 50;
  let offset = 0;
  let summary: ProductListResult['summary'] | null = null;
  const all: ProductCatalogEntry[] = [];
  let pagination: ProductListResult['pagination'] | null = null;

  while (true) {
    const page = await fetchPage(limit, offset);
    summary = page.summary;
    pagination = page.pagination;
    all.push(...page.products);
    if (!page.pagination.hasMore || page.pagination.nextOffset === null) break;
    offset = page.pagination.nextOffset;
    // Safety guard against accidental infinite loop; catalog is bounded.
    if (offset > 5000) break;
  }

  const total = pagination?.total ?? all.length;
  return {
    summary: summary ?? { generatedAt: new Date().toISOString(), totalProducts: all.length, availableNowCount: 0, outOfStockCount: 0, upcomingCount: 0, unknownCount: 0 },
    products: all,
    pagination: {
      total,
      offset: 0,
      limit: all.length || limit,
      returned: all.length,
      hasMore: false,
      nextOffset: null,
    },
  };
}

function collectRecommendedFromEntries(entries: ProductCatalogEntry[]): Array<{ id: string; title: string }> {
  const out: Array<{ id: string; title: string }> = [];
  const seen = new Set<string>();
  for (const p of entries) {
    for (const b of p.batches) {
      if (!b.isOrderableNow || seen.has(b.batchId)) continue;
      seen.add(b.batchId);
      out.push({ id: b.batchId, title: b.title });
      if (out.length >= 5) return out;
    }
  }
  return out;
}

async function buildDeterministicListAnswer(intent: Exclude<ListIntent, null>): Promise<HarvestAssistantResult> {
  if (intent === 'all') {
    const result = await fetchAllPages((limit, offset) => getAllProductAvailability(limit, offset, false));
    const lines = result.products.map((p, i) => formatProductLine(p, i));
    const answer = [
      `KrishiHaat catalog-এ মোট active পণ্য ${result.pagination.total}টি।`,
      'নোট: Available Now/এখন অর্ডারযোগ্য = active crop + open batch + availableKg>0। Upcoming Harvest/আসন্ন হার্ভেস্ট = future harvest date-এর open batch; future-harvest হলেও stock থাকলে সেটি Available Now-ও হতে পারে।',
      '',
      ...lines,
      '',
      `মোট দেখানো হয়েছে: ${result.pagination.returned}/${result.pagination.total} (no truncation).`,
    ].join('\n');
    return { answer, recommendedBatches: collectRecommendedFromEntries(result.products) };
  }

  if (intent === 'available') {
    const result = await fetchAllPages((limit, offset) => getAvailableProducts('', limit, offset, false));
    const lines = result.products.map((p, i) => formatProductLine(p, i));
    const answer = [
      `এখন অর্ডারযোগ্য (Available Now / pre-orderable now) পণ্য মোট ${result.pagination.total}টি।`,
      'নোট: যেসব future-harvest ব্যাচে stock আছে সেগুলোও এখন অর্ডারযোগ্য (Available Now) এবং একই সাথে Upcoming Harvest হতে পারে।',
      '',
      ...(lines.length ? lines : ['বর্তমানে কোনো পণ্য Available Now নেই।']),
      '',
      `মোট দেখানো হয়েছে: ${result.pagination.returned}/${result.pagination.total} (no truncation).`,
    ].join('\n');
    return { answer, recommendedBatches: collectRecommendedFromEntries(result.products) };
  }

  if (intent === 'out_of_stock') {
    const result = await fetchAllPages((limit, offset) => getOutOfStockProducts('', limit, offset, false));
    const lines = result.products.map((p, i) => formatProductLine(p, i));
    const answer = [
      `বর্তমানে Out of Stock / স্টক শেষ পণ্য মোট ${result.pagination.total}টি।`,
      '',
      ...(lines.length ? lines : ['বর্তমানে কোনো পণ্য Out of Stock নেই।']),
      '',
      `মোট দেখানো হয়েছে: ${result.pagination.returned}/${result.pagination.total} (no truncation).`,
    ].join('\n');
    return { answer, recommendedBatches: [] };
  }

  const result = await fetchAllPages((limit, offset) => getUpcomingProducts('', limit, offset, false));
  const lines = result.products.map((p, i) => formatProductLine(p, i));
  const answer = [
    `Upcoming Harvest / আসন্ন হার্ভেস্ট আছে এমন পণ্য মোট ${result.pagination.total}টি।`,
    'নোট: Future harvest date থাকলেও যদি open batch-এ availableKg > 0 থাকে, সেটি এখনই Available Now (pre-orderable) এবং Upcoming Harvest দুটোই।',
    '',
    ...(lines.length ? lines : ['বর্তমানে Upcoming Harvest তালিকায় কোনো পণ্য নেই।']),
    '',
    `মোট দেখানো হয়েছে: ${result.pagination.returned}/${result.pagination.total} (no truncation).`,
  ].join('\n');
  return { answer, recommendedBatches: collectRecommendedFromEntries(result.products) };
}

export type HarvestAssistantDeps = {
  aiClient?: {
    models: {
      generateContent: (params: unknown) => Promise<any>;
    };
  };
  sleepFn?: (ms: number) => Promise<void>;
  now?: () => number;
};

export async function askHarvestAssistant(message: string, deps: HarvestAssistantDeps = {}): Promise<HarvestAssistantResult> {
  if (!env.GEMINI_API_KEY && !deps.aiClient) {
    // Deterministic catalog answers can still work without Gemini for explicit list questions.
    const intent = detectCompleteListIntent(message);
    if (intent) return buildDeterministicListAnswer(intent);
    throw new ApiError(503, 'The Harvest Assistant is not configured yet. Please try again later.');
  }

  const intent = detectCompleteListIntent(message);
  if (intent) {
    // Deterministic server-side formatting for complete-list questions (no Gemini-controlled completeness).
    return buildDeterministicListAnswer(intent);
  }

  const ai = deps.aiClient ?? new GoogleGenAI({ apiKey: env.GEMINI_API_KEY });
  const contents: Content[] = [{ role: 'user', parts: [{ text: message }] }];
  const recommended = new Map<string, RecommendedBatch>();
  const resolvedProductNames = new Set<string>();
  const now = deps.now ?? Date.now;
  const deadlineAt = now() + OVERALL_DEADLINE_MS;
  let nudged = false;

  for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
    const remaining = deadlineAt - now();
    if (remaining <= 0) {
      logGeminiEvent('deadline_exceeded', { round, phase: 'before_generate' });
      throw new ApiError(504, 'The Harvest Assistant took too long to respond. Please try again.');
    }

    let response;
    let lastError: unknown;
    for (let attempt = 1; attempt <= GEMINI_MAX_ATTEMPTS; attempt++) {
      const attemptRemaining = deadlineAt - now();
      if (attemptRemaining <= 0) {
        logGeminiEvent('deadline_exceeded', { round, attempt, phase: 'before_attempt' });
        throw new ApiError(504, 'The Harvest Assistant took too long to respond. Please try again.');
      }
      const timeoutMs = Math.min(GEMINI_TIMEOUT_MS, attemptRemaining);
      try {
        response = await withTimeout(
          ai.models.generateContent({
            model: env.GEMINI_MODEL,
            contents,
            config: {
              systemInstruction: SYSTEM_INSTRUCTION,
              temperature: 0.2,
              tools: [{ functionDeclarations: TOOL_DECLARATIONS }],
            },
          }),
          timeoutMs,
        );
        lastError = undefined;
        break;
      } catch (error) {
        lastError = error;
        const classified = classifyGeminiError(error);
        const canRetry = classified.retryable && attempt < GEMINI_MAX_ATTEMPTS;
        logGeminiEvent('gemini_attempt_failed', {
          round,
          attempt,
          maxAttempts: GEMINI_MAX_ATTEMPTS,
          reason: classified.reason,
          status: classified.status,
          retryable: classified.retryable,
          willRetry: canRetry,
        });
        if (!canRetry) throw new ApiError(classified.status, classified.message);

        const backoff = GEMINI_RETRY_BACKOFF_MS * Math.pow(2, attempt - 1) + Math.floor(Math.random() * 150);
        const waitMs = Math.min(backoff, Math.max(0, deadlineAt - now() - 250));
        if (waitMs <= 0) {
          logGeminiEvent('deadline_exceeded', { round, attempt, phase: 'before_retry_wait' });
          throw new ApiError(classified.status, classified.message);
        }
        await (deps.sleepFn ?? sleep)(waitMs);
      }
    }

    if (!response) {
      if (lastError) mapGeminiError(lastError);
      throw new ApiError(502, 'The Harvest Assistant could not generate a response right now. Please try again.');
    }

    const candidate = response.candidates?.[0];
    const parts = (candidate?.content?.parts ?? []) as Array<Record<string, unknown>>;
    const functionCalls = parts.filter((p) => 'functionCall' in p && Boolean((p as { functionCall?: unknown }).functionCall));
    const finishReason = (candidate as { finishReason?: unknown } | undefined)?.finishReason;

    if (functionCalls.length > 0) {
      // Keep model's tool-call turn in history.
      contents.push({ role: 'model', parts: parts as Content['parts'] });

      const responseParts: Content['parts'] = [];
      for (const part of functionCalls) {
        const fc = (part as { functionCall: { name?: string; args?: Record<string, unknown> } }).functionCall;
        const name = fc.name ?? '';
        const args = (fc.args ?? {}) as ToolArgs;
        const result = await executeTool(name, args);
        collectRecommendedBatches(name, result, recommended, resolvedProductNames);
        responseParts.push({
          functionResponse: {
            name,
            response: { result },
          },
        } as unknown as NonNullable<Content['parts']>[number]);
      }

      contents.push({ role: 'user', parts: responseParts });
      continue;
    }

    const text = (response.text ?? '').trim();
    if (text) {
      const scoped = Array.from(recommended.values())
        .filter((r) => resolvedProductNames.has(normalizeProductIdentity(r.productName)))
        .slice(0, 5)
        .map(({ id, title }) => ({ id, title }));
      return {
        answer: text,
        recommendedBatches: resolvedProductNames.size > 0 ? scoped : [],
      };
    }

    // If model returned no text, ask it once more to summarize tool results (bounded).
    if (!nudged) {
      nudged = true;
      logGeminiEvent('empty_text_nudge', { round, finishReason: typeof finishReason === 'string' ? finishReason : undefined });
      contents.push({ role: 'user', parts: [{ text: 'Please answer the user clearly using the tool results you already have. Do not call tools again unless absolutely necessary.' }] });
      continue;
    }

    logGeminiEvent('loop_exhausted_empty_text', { round, finishReason: typeof finishReason === 'string' ? finishReason : undefined });
    break;
  }

  logGeminiEvent('loop_exhausted', { maxRounds: MAX_TOOL_ROUNDS, nudged });
  throw new ApiError(502, 'The Harvest Assistant could not complete the request. Please try again.');
}
