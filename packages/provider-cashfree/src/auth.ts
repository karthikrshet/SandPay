// Cashfree authenticates every call with x-client-id and x-client-secret headers and
// requires x-api-version. SandPay accepts the versions SDKs send today.
import { safeEqual, type GatewayCredential } from '@sandpay/gateway-kit';
import { authFailed, invalid, type CashfreeError } from './errors.ts';

export const API_VERSIONS = ['2022-09-01', '2023-08-01', '2025-01-01'] as const;

export type AuthResult = { ok: true; credential: GatewayCredential; version: string } | { ok: false; error: CashfreeError };

export function authenticate(headers: Record<string, string | string[] | undefined>, credentials: readonly GatewayCredential[]): AuthResult {
  const header = (name: string) => {
    const value = headers[name];
    return Array.isArray(value) ? value[0] : value;
  };
  const version = header('x-api-version');
  if (!version) return { ok: false, error: invalid('x-api-version missing in request header') };
  if (!(API_VERSIONS as readonly string[]).includes(version)) return { ok: false, error: invalid(`x-api-version ${version} is not supported`) };
  const id = header('x-client-id');
  const secret = header('x-client-secret');
  const credential = credentials.find((c) => c.id === id);
  if (!credential || !secret || !safeEqual(credential.secret, secret)) return { ok: false, error: authFailed() };
  return { ok: true, credential, version };
}
