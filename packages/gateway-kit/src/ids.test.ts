import { describe, expect, it } from 'vitest';
import { istDateTime, numericId } from './ids.ts';

describe('numeric ids', () => {
  it('derives stable ids of the requested length', () => {
    expect(numericId('pay_Abc')).toMatch(/^[1-9]\d{9}$/);
    expect(numericId('pay_Abc', 20)).toMatch(/^[1-9]\d{19}$/);
    expect(numericId('pay_Abc')).toBe(numericId('pay_Abc'));
    expect(numericId('pay_Abd')).not.toBe(numericId('pay_Abc'));
  });

  it('formats IST date-times', () => {
    expect(istDateTime(Date.UTC(2026, 10, 29, 18, 29, 1) / 1000)).toBe('2026-11-29 23:59:01');
  });
});
