// Hashing and signing primitives the Indian gateways use. Every comparison of a
// signature is constant-time, so a webhook receiver test cannot be timed.
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

export const sha256Hex = (input: string): string => createHash('sha256').update(input, 'utf8').digest('hex');

export const sha512Hex = (input: string): string => createHash('sha512').update(input, 'utf8').digest('hex');

export const hmacSha256Hex = (input: string, secret: string): string => createHmac('sha256', secret).update(input, 'utf8').digest('hex');

export const hmacSha256Base64 = (input: string, secret: string): string => createHmac('sha256', secret).update(input, 'utf8').digest('base64');

/** Constant-time string comparison; false for different lengths without leaking where they differ. */
export function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a, 'utf8');
  const right = Buffer.from(b, 'utf8');
  if (left.length !== right.length) {
    // Still spend the time of a comparison so length mismatches are not faster.
    timingSafeEqual(left, left);
    return false;
  }
  return timingSafeEqual(left, right);
}
