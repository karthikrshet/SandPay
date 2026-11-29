import { describe, expect, it } from 'vitest';
import { phonepeProvider } from './provider.ts';

describe('PhonePe provider', () => {
  it('is named phonepe and accepts only test client ids', () => {
    const provider = phonepeProvider();
    expect(provider.name).toBe('phonepe');
    expect(provider.isTestKeyId('SANDPAYTEST_CLIENT')).toBe(true);
    expect(provider.isTestKeyId('M22LIVE')).toBe(false);
  });

  it('refuses live-looking credentials at construction', () => {
    expect(() => phonepeProvider({ credentials: [{ id: 'M22SHOP', secret: 's' }] })).toThrow(/test credential/);
  });
});
