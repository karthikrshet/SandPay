import { sha256Hex } from '@sandpay/gateway-kit';
import { describe, expect, it } from 'vitest';
import { authorizationForSecret, callbackAuthorization, verifyCallback } from './signatures.ts';

describe('PhonePe callback signatures', () => {
  it('hashes username:password with SHA-256', () => {
    expect(callbackAuthorization('merchant', 'p@ss:word')).toBe(sha256Hex('merchant:p@ss:word'));
    expect(authorizationForSecret('merchant:p@ss:word')).toBe(sha256Hex('merchant:p@ss:word'));
  });

  it('verifies the Authorization header, with or without a SHA256 prefix', () => {
    const header = callbackAuthorization('u', 'p');
    expect(verifyCallback(header, 'u', 'p')).toBe(true);
    expect(verifyCallback(`SHA256 ${header}`, 'u', 'p')).toBe(true);
    expect(verifyCallback(header, 'u', 'wrong')).toBe(false);
    expect(verifyCallback(undefined, 'u', 'p')).toBe(false);
  });
});
