// Cashfree webhook signatures: base64(HMAC-SHA256(timestamp + rawBody, secret key)),
// sent as x-webhook-signature with the millisecond timestamp in x-webhook-timestamp.
import { hmacSha256Base64, safeEqual } from '@sandpay/gateway-kit';

export const webhookSignature = (timestamp: string, rawBody: string, secret: string): string => hmacSha256Base64(timestamp + rawBody, secret);

/** What a merchant's webhook handler does (Cashfree.PGVerifyWebhookSignature). */
export function verifyWebhookSignature(signature: string | undefined, rawBody: string, timestamp: string | undefined, secret: string): boolean {
  if (!signature || !timestamp) return false;
  return safeEqual(signature, webhookSignature(timestamp, rawBody, secret));
}
