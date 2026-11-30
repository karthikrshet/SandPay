// Stripe-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256 of "t.body" with the whsec secret>.
import { hmacSha256Hex, safeEqual } from '@sandpay/gateway-kit';

export const stripeSignature = (body: string, secret: string, timestamp: number): string => `t=${String(timestamp)},v1=${hmacSha256Hex(`${String(timestamp)}.${body}`, secret)}`;

/** The same check stripe.webhooks.constructEvent does, with a tolerance in seconds. */
export function verifyStripeSignature(header: string, body: string, secret: string, now: number, tolerance = 300): boolean {
  const parts = header.split(',').map((p) => p.split('='));
  const t = Number(parts.find(([k]) => k === 't')?.[1]);
  if (!Number.isFinite(t) || Math.abs(now - t) > tolerance) return false;
  const expected = hmacSha256Hex(`${String(t)}.${body}`, secret);
  return parts.some(([k, v]) => k === 'v1' && v !== undefined && safeEqual(v, expected));
}
