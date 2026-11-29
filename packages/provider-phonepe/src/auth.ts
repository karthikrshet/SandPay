// PhonePe v2 auth: the merchant exchanges client id/secret/version for an O-Bearer token,
// then sends `Authorization: O-Bearer <token>` on every API call. Tokens live in memory
// (a restart invalidates them; SDKs fetch a new one on 401, as with the real gateway).
import { randomBytes } from 'node:crypto';
import { safeEqual, type GatewayCredential } from '@sandpay/gateway-kit';

export const TOKEN_TTL_SECONDS = 3600;

export interface IssuedToken {
  access_token: string;
  encrypted_access_token: string;
  expires_in: number;
  issued_at: number;
  expires_at: number;
  session_expires_at: number;
  token_type: 'O-Bearer';
}

export interface TokenStore {
  issue(clientId: string, now: number): IssuedToken;
  /** The client id a token belongs to, or null if unknown or expired. */
  verify(header: string | undefined, now: number): string | null;
  clear(): void;
}

export function createTokenStore(): TokenStore {
  const tokens = new Map<string, { clientId: string; expiresAt: number }>();
  return {
    issue(clientId, now) {
      const token = `sp_ppt_${randomBytes(24).toString('base64url')}`;
      const expiresAt = now + TOKEN_TTL_SECONDS;
      tokens.set(token, { clientId, expiresAt });
      // Keep the store bounded: drop expired tokens whenever a new one is issued.
      for (const [key, value] of tokens) if (value.expiresAt <= now) tokens.delete(key);
      return { access_token: token, encrypted_access_token: token, expires_in: TOKEN_TTL_SECONDS, issued_at: now, expires_at: expiresAt, session_expires_at: expiresAt, token_type: 'O-Bearer' };
    },
    verify(header, now) {
      const match = /^O-Bearer\s+(\S+)$/.exec(header ?? '');
      const entry = match?.[1] ? tokens.get(match[1]) : undefined;
      if (!entry || entry.expiresAt <= now) return null;
      return entry.clientId;
    },
    clear: () => tokens.clear(),
  };
}

/** Checks a token request against the configured credentials in constant time. */
export function checkClient(credentials: readonly GatewayCredential[], form: { client_id: string; client_secret: string; client_version: string }): GatewayCredential | null {
  const credential = credentials.find((c) => c.id === form.client_id);
  if (!credential) return null;
  const versionOk = (credential.extra?.clientVersion ?? '1') === form.client_version;
  return safeEqual(credential.secret, form.client_secret) && versionOk ? credential : null;
}
