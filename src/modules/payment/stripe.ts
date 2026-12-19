import Stripe from 'stripe';

import { env } from '../../config/env';
import { ApiError } from '../../utils/ApiError';

let stripeClient: Stripe | null = null;

export function getStripe(): Stripe {
  if (!env.STRIPE_SECRET_KEY) {
    throw ApiError.badRequest('Online payment is not configured yet. Please contact support or try again later.');
  }
  if (!stripeClient) {
    stripeClient = new Stripe(env.STRIPE_SECRET_KEY);
  }
  return stripeClient;
}

export interface CreateCheckoutSessionInput {
  tranId: string;
  orderId: string;
  batchTitle: string;
  cropName: string;
  quantityKg: number;
  unitAmountMinor: number;
  currency: string;
  buyerEmail: string;
  successUrl: string;
  cancelUrl: string;
}

export async function createCheckoutSession(input: CreateCheckoutSessionInput): Promise<{ url: string; sessionId: string }> {
  const stripe = getStripe();

  try {
    const session = await stripe.checkout.sessions.create({
      mode: 'payment',
      client_reference_id: input.tranId,
      customer_email: input.buyerEmail,
      line_items: [
        {
          quantity: 1,
          price_data: {
            currency: input.currency.toLowerCase(),
            unit_amount: input.unitAmountMinor,
            product_data: {
              name: input.batchTitle,
              description: `${input.cropName} • ${input.quantityKg} kg (including delivery charge)`,
            },
          },
        },
      ],
      metadata: {
        tranId: input.tranId,
        orderId: input.orderId,
      },
      success_url: input.successUrl,
      cancel_url: input.cancelUrl,
    });

    if (!session.url) {
      throw new Error('Stripe did not return a checkout URL.');
    }

    return { url: session.url, sessionId: session.id };
  } catch (error: unknown) {
    const stripeError = error as { type?: string; code?: string; message?: string; raw?: { message?: string } };
    const message = stripeError?.raw?.message || stripeError?.message || 'Stripe checkout session could not be created.';
    // If currency is unsupported, surface exact error (do not silently convert).
    if (String(message).toLowerCase().includes('currency') || stripeError?.code === 'currency_not_supported') {
      throw new Error(`Stripe currency error: ${message}`);
    }
    throw new Error(message);
  }
}

export async function retrieveCheckoutSession(sessionId: string): Promise<Stripe.Checkout.Session> {
  const stripe = getStripe();
  return stripe.checkout.sessions.retrieve(sessionId);
}

export function isSessionPaid(session: Stripe.Checkout.Session): boolean {
  return session.payment_status === 'paid';
}

export function amountsMatch(expectedMinor: number, actualMinor: unknown): boolean {
  const parsed = typeof actualMinor === 'number' ? actualMinor : Number(actualMinor);
  if (!Number.isFinite(parsed)) return false;
  return Math.round(parsed) === Math.round(expectedMinor);
}
