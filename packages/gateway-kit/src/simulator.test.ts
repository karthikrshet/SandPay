import { createRandom } from '@sandpay/core';
import { describe, expect, it } from 'vitest';
import { DEFAULT_ODDS, parseOdds, rollOutcome, SIMULATED_FAILURES, validateOdds } from './simulator.ts';

describe('payment simulator', () => {
  it('always succeeds with the default odds', () => {
    const random = createRandom('sim');
    for (let i = 0; i < 50; i++) expect(rollOutcome(DEFAULT_ODDS, random).id).toBe('success');
  });

  it('follows the configured odds over many draws', () => {
    const random = createRandom('odds');
    const counts: Record<string, number> = {};
    for (let i = 0; i < 10_000; i++) {
      const id = rollOutcome({ success: 0.7, pending: 0.1, failure: 0.2 }, random).id;
      const bucket = id === 'success' || id === 'pending' ? id : 'failure';
      counts[bucket] = (counts[bucket] ?? 0) + 1;
    }
    expect(counts.success).toBeGreaterThan(6700);
    expect(counts.success).toBeLessThan(7300);
    expect(counts.pending).toBeGreaterThan(800);
    expect(counts.failure).toBeGreaterThan(1800);
  });

  it('draws failures only from real failure outcomes', () => {
    const random = createRandom('fail');
    for (let i = 0; i < 100; i++) expect(SIMULATED_FAILURES).toContain(rollOutcome({ success: 0, pending: 0, failure: 1 }, random).id);
  });

  it('is reproducible with a seed', () => {
    const draw = () => Array.from({ length: 20 }, ((r) => () => rollOutcome({ success: 1, pending: 1, failure: 1 }, r).id)(createRandom('same')));
    expect(draw()).toEqual(draw());
  });

  it('parses and validates odds', () => {
    expect(parseOdds('success=0.8, failure=0.2')).toEqual({ success: 0.8, pending: 0, failure: 0.2 });
    expect(() => parseOdds('success=0')).toThrow(/above 0/);
    expect(() => parseOdds('win=1')).toThrow(/unknown odds key/);
    expect(() => validateOdds({ failure: -1 })).toThrow(/≥ 0/);
    expect(() => parseOdds('success=abc')).toThrow(/number/);
  });
});
