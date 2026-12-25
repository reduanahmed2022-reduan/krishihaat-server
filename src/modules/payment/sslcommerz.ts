import { env } from '../../config/env';

const SANDBOX_SESSION_API = 'https://sandbox.sslcommerz.com/gwprocess/v4/api.php';
const SANDBOX_VALIDATION_API = 'https://sandbox.sslcommerz.com/validator/api/validationserverAPI.php';
const LIVE_SESSION_API = 'https://securepay.sslcommerz.com/gwprocess/v4/api.php';
const LIVE_VALIDATION_API = 'https://securepay.sslcommerz.com/validator/api/validationserverAPI.php';

const REQUEST_TIMEOUT_MS = 15000;

export type SSLCommerzStatus = string;

export interface SSLCommerzInitRequest {
  tranId: string;
  totalAmount: number;
  currency: 'BDT';
  productName: string;
  productCategory: string;
  productProfile: 'general' | 'physical-goods' | 'non-physical-goods';
  cusName: string;
  cusEmail: string;
  cusPhone: string;
  cusAddress: string;
  cusCity: string;
  cusPostcode: string;
  cusCountry: string;
  successUrl: string;
  failUrl: string;
  cancelUrl: string;
  ipnUrl: string;
  valueA?: string;
}

export interface SSLCommerzInitResponse {
  status?: string;
  failedreason?: string;
  sessionkey?: string;
  GatewayPageURL?: string;
  redirectGatewayURL?: string;
}

export interface SSLCommerzValidationResponse {
  status?: SSLCommerzStatus;
  tran_date?: string;
  tran_id?: string;
  val_id?: string;
  amount?: string | number;
  store_amount?: string | number;
  currency?: string;
  bank_tran_id?: string;
  card_type?: string;
  card_no?: string;
  card_issuer?: string;
  card_brand?: string;
  card_issuer_country?: string;
  card_issuer_country_code?: string;
  currency_type?: string;
  currency_amount?: string | number;
  value_a?: string;
  value_b?: string;
  value_c?: string;
  value_d?: string;
  risk_level?: string | number;
  risk_title?: string;
  APIConnect?: string;
  validated_on?: string;
}

export interface SSLCommerzGatewayError extends Error {
  statusCode: number;
  retryable?: boolean;
}

export function isRetryableGatewayError(error: unknown): error is SSLCommerzGatewayError {
  return (
    typeof error === 'object' &&
    error !== null &&
    'retryable' in error &&
    (error as { retryable?: unknown }).retryable === true
  );
}

function isSandboxMode(): boolean {
  const flag = env.SSLCOMMERZ_IS_SANDBOX.trim().toLowerCase();
  // Sandbox is the development default. Live is allowed only when explicitly disabled
  // in a production environment.
  if (flag === 'false') {
    return env.NODE_ENV !== 'production' ? true : false;
  }
  return true;
}

function getEndpoints(): { sessionApi: string; validationApi: string } {
  if (isSandboxMode()) {
    return { sessionApi: SANDBOX_SESSION_API, validationApi: SANDBOX_VALIDATION_API };
  }
  return { sessionApi: LIVE_SESSION_API, validationApi: LIVE_VALIDATION_API };
}

function getCredentials(): { storeId: string; storePasswd: string } {
  const storeId = env.SSLCOMMERZ_STORE_ID.trim();
  const storePasswd = env.SSLCOMMERZ_STORE_PASSWORD.trim();
  if (!storeId || !storePasswd) {
    const error = new Error('Payment gateway is not configured. Please contact support.') as SSLCommerzGatewayError;
    error.statusCode = 503;
    throw error;
  }
  return { storeId, storePasswd };
}

function toAmountString(amount: number): string {
  return amount.toFixed(2);
}

export function normalizeAmount(value: string | number | undefined | null): string | null {
  if (value === undefined || value === null || value === '') return null;
  const n = typeof value === 'number' ? value : Number(String(value).trim());
  if (!Number.isFinite(n)) return null;
  return n.toFixed(2);
}

export function amountsMatch(expected: number, actual: string | number | undefined | null): boolean {
  const expectedNorm = normalizeAmount(expected);
  const actualNorm = normalizeAmount(actual);
  return expectedNorm !== null && actualNorm !== null && expectedNorm === actualNorm;
}

async function fetchWithTimeout(url: string, init: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      const timeoutError = new Error('Payment gateway timed out. Please try again.') as SSLCommerzGatewayError;
      timeoutError.statusCode = 504;
      timeoutError.retryable = true;
      throw timeoutError;
    }
    const networkError = new Error('Could not reach the payment gateway. Please try again.') as SSLCommerzGatewayError;
    networkError.statusCode = 502;
    networkError.retryable = true;
    throw networkError;
  } finally {
    clearTimeout(timer);
  }
}

export async function initSSLCommerzSession(input: SSLCommerzInitRequest): Promise<{ gatewayUrl: string; sessionKey: string }> {
  const { storeId, storePasswd } = getCredentials();
  const { sessionApi } = getEndpoints();

  const body = new URLSearchParams({
    store_id: storeId,
    store_passwd: storePasswd,
    total_amount: toAmountString(input.totalAmount),
    currency: input.currency,
    tran_id: input.tranId,
    success_url: input.successUrl,
    fail_url: input.failUrl,
    cancel_url: input.cancelUrl,
    ipn_url: input.ipnUrl,
    product_name: input.productName,
    product_category: input.productCategory,
    product_profile: input.productProfile,
    cus_name: input.cusName,
    cus_email: input.cusEmail,
    cus_add1: input.cusAddress,
    cus_city: input.cusCity,
    cus_postcode: input.cusPostcode,
    cus_country: input.cusCountry,
    cus_phone: input.cusPhone,
    shipping_method: 'NO',
    num_of_item: '1',
    weight_of_items: '1',
    value_a: input.valueA ?? '',
  });

  const response = await fetchWithTimeout(sessionApi, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });

  let data: SSLCommerzInitResponse | null = null;
  try {
    data = (await response.json()) as SSLCommerzInitResponse;
  } catch {
    data = null;
  }

  if (!response.ok || !data) {
    const error = new Error('Payment gateway returned an invalid response. Please try again.') as SSLCommerzGatewayError;
    error.statusCode = 502;
    throw error;
  }

  const gatewayUrl = (data.GatewayPageURL || data.redirectGatewayURL || '').trim();
  if (data.status !== 'SUCCESS' || !gatewayUrl) {
    const reason = (data.failedreason || '').trim();
    const error = new Error(reason || 'Could not start the payment session. Please try again.') as SSLCommerzGatewayError;
    error.statusCode = 502;
    throw error;
  }

  return { gatewayUrl, sessionKey: (data.sessionkey || '').trim() };
}

export async function validateSSLCommerzTransaction(valId: string): Promise<SSLCommerzValidationResponse> {
  const cleanValId = valId.trim();
  if (!cleanValId) {
    const error = new Error('Missing validation id.') as SSLCommerzGatewayError;
    error.statusCode = 400;
    error.retryable = false;
    throw error;
  }

  const { storeId, storePasswd } = getCredentials();
  const { validationApi } = getEndpoints();
  const url = new URL(validationApi);
  url.searchParams.set('val_id', cleanValId);
  url.searchParams.set('store_id', storeId);
  url.searchParams.set('store_passwd', storePasswd);
  url.searchParams.set('format', 'json');

  const response = await fetchWithTimeout(url.toString(), { method: 'GET' });
  if (!response.ok) {
    const error = new Error('Payment validation service returned an unavailable response.') as SSLCommerzGatewayError;
    error.statusCode = 502;
    error.retryable = true;
    throw error;
  }

  try {
    return (await response.json()) as SSLCommerzValidationResponse;
  } catch {
    const error = new Error('Payment validation service returned an invalid response.') as SSLCommerzGatewayError;
    error.statusCode = 502;
    error.retryable = true;
    throw error;
  }
}

export function isValidationSuccessful(data: SSLCommerzValidationResponse | null): boolean {
  if (!data) return false;
  const status = String(data.status || '').toUpperCase();
  return status === 'VALID' || status === 'VALIDATED';
}

export function isRiskyTransaction(data: SSLCommerzValidationResponse): boolean {
  const risk = String(data.risk_level ?? '').trim();
  return risk === '1';
}


