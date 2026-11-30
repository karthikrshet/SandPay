// Instamojo webhook MAC: the payload's values, ordered by key (case-insensitive, `mac`
// excluded), joined with "|", HMAC-SHA1 with the private salt, hex.
import { createHmac } from 'node:crypto';
import { safeEqual } from '@sandpay/gateway-kit';

export function webhookMac(fields: Record<string, string>, salt: string): string {
  const message = Object.keys(fields)
    .filter((k) => k !== 'mac')
    .sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()))
    .map((k) => fields[k] ?? '')
    .join('|');
  return createHmac('sha1', salt).update(message, 'utf8').digest('hex');
}

export const verifyWebhookMac = (fields: Record<string, string>, salt: string): boolean => typeof fields.mac === 'string' && safeEqual(fields.mac, webhookMac(fields, salt));
