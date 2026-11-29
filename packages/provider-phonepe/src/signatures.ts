// PhonePe signs S2S callbacks with `Authorization: SHA256(username:password)`, where the
// username and password are the ones the merchant set on the PhonePe dashboard. SandPay
// takes them from the webhook target's secret, written "username:password".
import { safeEqual, sha256Hex } from '@sandpay/gateway-kit';

export const callbackAuthorization = (username: string, password: string): string => sha256Hex(`${username}:${password}`);

/** Accepts a target secret "user:pass" (or a ready-made credential string). */
export function authorizationForSecret(secret: string): string {
  const colon = secret.indexOf(':');
  return colon === -1 ? sha256Hex(secret) : callbackAuthorization(secret.slice(0, colon), secret.slice(colon + 1));
}

/** What a merchant's callback handler does; exported for examples and the compat suite. */
export const verifyCallback = (header: string | undefined, username: string, password: string): boolean =>
  typeof header === 'string' && safeEqual(header.replace(/^SHA256\s+/i, '').toLowerCase(), callbackAuthorization(username, password));
