import { describe, expect, it } from 'vitest';
import { checksumMatches, checksumString, dataChecksum, fieldsChecksum } from './checksum.ts';

describe('Zaakpay checksums', () => {
  it('sorts non-empty fields and skips checksum', () => {
    expect(checksumString({ orderId: 'Z1', amount: '100', buyerEmail: '', checksum: 'x', currency: 'INR' })).toBe('amount=100&currency=INR&orderId=Z1&');
  });
  it('signs fields and data, and compares case-insensitively', () => {
    const sum = fieldsChecksum({ a: '1' }, 's');
    expect(sum).toMatch(/^[0-9a-f]{64}$/);
    expect(checksumMatches(sum.toUpperCase(), sum)).toBe(true);
    expect(checksumMatches(undefined, sum)).toBe(false);
    expect(dataChecksum('{"a":1}', 's')).not.toBe(dataChecksum('{"a":2}', 's'));
  });
});
