import { describe, expect, it } from 'vitest';
import { checksum, crc32, istDate, privateKey, secureHash } from './checksum.ts';

const C = { mercid: 'M1', username: 'u', password: 'p', secret: 's' };

describe('Airpay hashing', () => {
  it('computes crc32 like PHP crc32()', () => {
    expect(crc32('The quick brown fox jumps over the lazy dog')).toBe(0x414fa339);
  });
  it('uses the IST date in checksums', () => {
    expect(istDate(Date.UTC(2026, 10, 30, 20) / 1000)).toBe('2026-12-01');
    expect(checksum(C, ['a', 'b'], 0)).not.toBe(checksum(C, ['a', 'c'], 0));
    expect(privateKey(C)).toMatch(/^[0-9a-f]{64}$/);
  });
  it('builds ap_SecureHash as an unsigned decimal', () => {
    expect(secureHash({ TRANSACTIONID: 'T', APTRANSACTIONID: '1', AMOUNT: '1.00', TRANSACTIONSTATUS: '200', MESSAGE: 'ok' }, C)).toMatch(/^\d+$/);
  });
});
