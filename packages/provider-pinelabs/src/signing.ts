// Plural webhook and callback signing. Webhooks follow the Standard Webhooks scheme:
//   webhook-signature: v1,base64(HMAC-SHA256(`${webhook-id}.${webhook-timestamp}.${body}`))
// and the browser callback carries a hex HMAC-SHA256 over "order_id=…&status=…".
import { createHmac } from 'node:crypto';
import { safeEqual } from '@sandpay/gateway-kit';

export const webhookSignature = (id: string, timestamp: string, body: string, secret: string): string =>
  `v1,${createHmac('sha256', secret).update(`${id}.${timestamp}.${body}`, 'utf8').digest('base64')}`;

export function verifyWebhook(headers: Record<string, string | undefined>, body: string, secret: string): boolean {
  const id = headers['webhook-id'];
  const timestamp = headers['webhook-timestamp'];
  const signature = headers['webhook-signature'];
  if (!id || !timestamp || !signature) return false;
  const expected = webhookSignature(id, timestamp, body, secret);
  return signature.split(' ').some((candidate) => safeEqual(candidate, expected));
}

export const callbackSignature = (orderId: string, status: string, secret: string): string => createHmac('sha256', secret).update(`order_id=${orderId}&status=${status}`, 'utf8').digest('hex');
