// PayPal signs webhooks with RSA and a certificate. SandPay signs with HMAC-SHA256 instead
// (paypal-auth-algo: SANDPAY-HMAC-SHA256) over the same transmission string, and answers
// POST /v1/notifications/verify-webhook-signature like PayPal does — so code that verifies
// through that API works unchanged. Local RSA verification of SandPay webhooks will not.
//   message = <transmission_id>|<transmission_time>|<webhook_id>|<crc32 of the raw body>
import { crc32 } from 'node:zlib';
import { hmacSha256Base64, safeEqual } from '@sandpay/gateway-kit';

export const AUTH_ALGO = 'SANDPAY-HMAC-SHA256';

export const transmissionMessage = (transmissionId: string, time: string, webhookId: string, body: string): string => `${transmissionId}|${time}|${webhookId}|${String(crc32(body))}`;

export const transmissionSignature = (transmissionId: string, time: string, webhookId: string, body: string, secret: string): string => hmacSha256Base64(transmissionMessage(transmissionId, time, webhookId, body), secret);

export function verifyTransmission(input: { transmissionId: string; time: string; webhookId: string; body: string; signature: string }, secret: string): boolean {
  return safeEqual(input.signature, transmissionSignature(input.transmissionId, input.time, input.webhookId, input.body, secret));
}
