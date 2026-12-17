import { env, isSslCommerzLive } from '../../config/env';
import { ApiError } from '../../utils/ApiError';

const SANDBOX_BASE = 'https://sandbox.sslcommerz.com';
const LIVE_BASE = 'https://securepay.sslcommerz.com';

export interface SslCommerzInitPayload {
  total_amount: number;
  currency: 'BDT';
  tran_id: string;
  success_url: string;
  fail_url: string;
  cancel_url: string;
  ipn_url?: string;
  product_name: string;
  product_category: string;
  product_profile: 'general';
  cus_name: string;
  cus_email: string;
  cus_add1: string;
  cus_city: string;
  cus_state: string;
  cus_postcode: string;
  cus_country: 'Bangladesh';
  cus_phone: string;
  shipping_method: 'NO';
  num_of_item: number;
}

export interface SslCommerzInitResponse {
  status?: string;
  failedreason?: string;
  GatewayPageURL?: string;
  sessionkey?: string;
}

export interface SslCommerzValidationResponse {
  status?: string;
  tran_id?: string;
  val_id?: string;
  amount?: string | number;
  currency?: string;
  card_type?: string;
  store_amount?: string | number;
  risk_level?: string;
}

function getBaseUrl(): string {
  return isSslCommerzLive() ? LIVE_BASE : SANDBOX_BASE;
}

export function assertSslCommerzConfigured(): void {
  if (!env.SSLCOMMERZ_STORE_ID || !env.SSLCOMMERZ_STORE_PASSWORD) {
    throw ApiError.badRequest(
      'Online payment is not configured yet. Please contact support or try again later.',
    );
  }
  if (isSslCommerzLive()) {
    // Safety guard: assignment requires sandbox mode.
    throw ApiError.badRequest('Live payment mode is not enabled for this release.');
  }
}

export async function initSslCommerzPayment(
  payload: SslCommerzInitPayload,
): Promise<{ gatewayUrl: string; sessionKey: string }> {
  assertSslCommerzConfigured();

  const body = new URLSearchParams();
  body.set('store_id', env.SSLCOMMERZ_STORE_ID);
  body.set('store_passwd', env.SSLCOMMERZ_STORE_PASSWORD);
  for (const [key, value] of Object.entries(payload)) {
    if (value !== undefined && value !== null) {
      body.set(key, String(value));
    }
  }

  const response = await fetch(`${getBaseUrl()}/gwprocess/v4/api.php`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });

  const data = (await response.json().catch(() => null)) as SslCommerzInitResponse | null;
  if (!response.ok || !data) {
    throw new Error('Failed to initialize SSLCommerz payment session.');
  }

  const gatewayUrl = typeof data.GatewayPageURL === 'string' ? data.GatewayPageURL : '';
  if (!gatewayUrl) {
    const reason = typeof data.failedreason === 'string' && data.failedreason.trim()
      ? data.failedreason.trim()
      : 'SSLCommerz did not return a payment gateway URL.';
    throw new Error(reason);
  }

  return {
    gatewayUrl,
    sessionKey: typeof data.sessionkey === 'string' ? data.sessionkey : '',
  };
}

export async function validateSslCommerzPayment(
  valId: string,
): Promise<SslCommerzValidationResponse> {
  assertSslCommerzConfigured();

  const url = new URL(`${getBaseUrl()}/validator/api/validationserverAPI.php`);
  url.searchParams.set('val_id', valId);
  url.searchParams.set('store_id', env.SSLCOMMERZ_STORE_ID);
  url.searchParams.set('store_passwd', env.SSLCOMMERZ_STORE_PASSWORD);
  url.searchParams.set('format', 'json');
  url.searchParams.set('v', '1');

  const response = await fetch(url.toString(), { method: 'GET' });
  const data = (await response.json().catch(() => null)) as SslCommerzValidationResponse | null;

  if (!response.ok || !data) {
    throw new Error('Failed to validate payment with SSLCommerz.');
  }

  return data;
}

export function amountsMatch(expected: number, actual: unknown): boolean {
  const parsed = typeof actual === 'number' ? actual : Number(actual);
  if (!Number.isFinite(parsed)) return false;
  return Math.abs(parsed - expected) < 0.01;
}
