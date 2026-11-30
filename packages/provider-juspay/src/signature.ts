// Juspay's return-URL signature: the params (without signature and
// signature_algorithm) sorted by key, each "key=value" URL-encoded and joined with "&",
// the whole string URL-encoded again, then base64(HMAC-SHA256(…, response key)).
import { createHmac } from 'node:crypto';
import { safeEqual } from '@sandpay/gateway-kit';

const EXCLUDED = new Set(['signature', 'signature_algorithm']);

export function signatureBase(params: Record<string, string>): string {
  const joined = Object.keys(params)
    .filter((k) => !EXCLUDED.has(k))
    .sort()
    .map((k) => `${encodeURIComponent(k)}=${encodeURIComponent(params[k] ?? '')}`)
    .join('&');
  return encodeURIComponent(joined);
}

export const returnSignature = (params: Record<string, string>, responseKey: string): string => createHmac('sha256', responseKey).update(signatureBase(params), 'utf8').digest('base64');

export const verifyReturnSignature = (params: Record<string, string>, responseKey: string): boolean =>
  params.signature_algorithm === 'HMAC-SHA256' && typeof params.signature === 'string' && safeEqual(params.signature, returnSignature(params, responseKey));
