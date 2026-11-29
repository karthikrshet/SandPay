import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { formatInr, paiseToRupees, paiseToRupeeString, rupeesToPaise } from './money.ts';

describe('rupee amounts', () => {
  it('parses rupees into integer paise', () => {
    expect(rupeesToPaise('100')).toBe(10000);
    expect(rupeesToPaise('100.5')).toBe(10050);
    expect(rupeesToPaise('100.05')).toBe(10005);
    expect(rupeesToPaise(0.1)).toBe(10);
    expect(rupeesToPaise(1.15)).toBe(115);
    expect(rupeesToPaise(' 7.00 ')).toBe(700);
  });

  it('rejects negatives, extra decimals, exponents and junk', () => {
    for (const bad of ['-1', '1.234', '1e3', '01', '', 'abc', '1.', '.5', NaN, Infinity, null, undefined, {}]) {
      expect(rupeesToPaise(bad)).toBeNull();
    }
  });

  it('formats paise as rupees', () => {
    expect(paiseToRupeeString(10050)).toBe('100.50');
    expect(paiseToRupeeString(5)).toBe('0.05');
    expect(paiseToRupees(10050)).toBe(100.5);
    expect(formatInr(123450)).toBe('₹1,234.50');
  });

  it('round-trips every paise amount', () => {
    fc.assert(fc.property(fc.integer({ min: 0, max: 10_000_000_000 }), (paise) => rupeesToPaise(paiseToRupeeString(paise)) === paise));
  });
});
