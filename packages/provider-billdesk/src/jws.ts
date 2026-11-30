// BillDesk v1.2 messages are compact JWS (HS256) with the merchant's client id in the
// protected header. Request and response bodies, return data and webhooks all use it.
import { createHmac } from 'node:crypto';
import { safeEqual } from '@sandpay/gateway-kit';

export interface JwsHeader {
  alg: 'HS256';
  clientid: string;
  [key: string]: string;
}

const b64url = (input: string | Buffer): string => Buffer.from(input).toString('base64url');
const sign = (input: string, secret: string): string => createHmac('sha256', secret).update(input).digest('base64url');

export function signJws(payload: unknown, clientid: string, secret: string): string {
  const header: JwsHeader = { alg: 'HS256', clientid };
  const input = `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(payload))}`;
  return `${input}.${sign(input, secret)}`;
}

/** Splits a token without checking it, so the caller can find the client's secret. */
export function decodeJws(token: string): { header: Partial<JwsHeader>; payload: unknown } | null {
  const parts = token.trim().split('.');
  if (parts.length !== 3) return null;
  try {
    return { header: JSON.parse(Buffer.from(parts[0] ?? '', 'base64url').toString('utf8')) as Partial<JwsHeader>, payload: JSON.parse(Buffer.from(parts[1] ?? '', 'base64url').toString('utf8')) as unknown };
  } catch {
    return null;
  }
}

export function verifyJws(token: string, secret: string): boolean {
  const parts = token.trim().split('.');
  if (parts.length !== 3) return false;
  const header = decodeJws(token)?.header;
  if (header?.alg !== 'HS256') return false;
  return safeEqual(parts[2] ?? '', sign(`${parts[0] ?? ''}.${parts[1] ?? ''}`, secret));
}
