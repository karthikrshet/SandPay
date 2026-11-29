import { describe, expect, it } from 'vitest';
import { assertTestCredential, DEMO_CREDENTIALS, redactId } from './credentials.ts';

describe('gateway credentials', () => {
  it('accepts every demo credential', () => {
    for (const [gateway, credential] of Object.entries(DEMO_CREDENTIALS)) {
      expect(() => assertTestCredential(gateway as keyof typeof DEMO_CREDENTIALS, credential)).not.toThrow();
    }
  });

  it('refuses live-looking credentials per gateway', () => {
    expect(() => assertTestCredential('phonepe', { id: 'M22SHOPLIVE', secret: 's' })).toThrow(/PhonePe/);
    expect(() => assertTestCredential('cashfree', { id: '12345abc', secret: 's' })).toThrow(/start with TEST/);
    expect(() => assertTestCredential('cashfree', { id: 'TEST1', secret: 'cfsk_ma_prod_x' })).toThrow(/_prod_/);
    expect(() => assertTestCredential('payu', { id: 'prodKey', secret: 's' })).toThrow(/prod/);
    expect(() => assertTestCredential('paytm', { id: 'SHOPMID12345', secret: 'SandPayPaytmKey1' })).toThrow(/Paytm/);
    expect(() => assertTestCredential('paytm', { id: 'SANDPAYTEST1', secret: 'short' })).toThrow(/16 bytes/);
  });

  it('requires both id and secret and never echoes the full id', () => {
    expect(() => assertTestCredential('payu', { id: '', secret: 's' })).toThrow(/required/);
    expect(() => assertTestCredential('paytm', { id: 'LIVEMERCHANT0001', secret: 'k' })).toThrow(/^paytm: LIVEME…/);
    expect(redactId('SANDPAYTEST')).toBe('SANDPA…');
    expect(redactId('abc')).toBe('ab…');
  });
});
