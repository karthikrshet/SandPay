import { describe, expect, it } from 'vitest';
import { hmacSha256Base64, hmacSha256Hex, safeEqual, sha256Hex, sha512Hex } from './crypto.ts';

describe('crypto helpers', () => {
  it('hashes with SHA-256 and SHA-512 as lowercase hex', () => {
    expect(sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(sha512Hex('abc')).toMatch(/^ddaf35a193617aba[0-9a-f]{112}$/);
  });

  it('signs with HMAC-SHA256 in hex and base64', () => {
    expect(hmacSha256Hex('data', 'key')).toBe('5031fe3d989c6d1537a013fa6e739da23463fdaec3b70137d828e36ace221bd0');
    expect(hmacSha256Base64('data', 'key')).toBe(Buffer.from(hmacSha256Hex('data', 'key'), 'hex').toString('base64'));
  });

  it('compares in constant time', () => {
    expect(safeEqual('abc', 'abc')).toBe(true);
    expect(safeEqual('abc', 'abd')).toBe(false);
    expect(safeEqual('abc', 'abcd')).toBe(false);
    expect(safeEqual('', '')).toBe(true);
  });
});
