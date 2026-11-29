import { describe, expect, it } from 'vitest';
import { APP_PROVIDERS, BANKS, CARDLESS_EMI_PROVIDERS, EMI_TENURES, isPaymentMethod, METHOD_LABELS, PAYLATER_PROVIDERS, PAYMENT_METHODS, WALLETS } from './index.ts';

describe('payment method catalogue', () => {
  it('labels every method', () => {
    expect(PAYMENT_METHODS).toHaveLength(9);
    for (const method of PAYMENT_METHODS) expect(METHOD_LABELS[method]).toBeTruthy();
  });

  it('recognises methods', () => {
    expect(isPaymentMethod('paylater')).toBe(true);
    expect(isPaymentMethod('cash')).toBe(false);
  });

  it('has unique codes in every option list', () => {
    for (const list of [BANKS, WALLETS, PAYLATER_PROVIDERS, CARDLESS_EMI_PROVIDERS, APP_PROVIDERS]) {
      const codes = list.map(([code]) => code);
      expect(new Set(codes).size).toBe(codes.length);
    }
    expect([...EMI_TENURES]).toEqual([...EMI_TENURES].sort((a, b) => a - b));
  });
});
