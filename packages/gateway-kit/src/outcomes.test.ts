import { describe, expect, it } from 'vitest';
import { findOutcome, MAGIC_CARDS, MAGIC_VPAS, resolveOutcome, TEST_OUTCOMES } from './outcomes.ts';

describe('test outcomes', () => {
  it('has unique ids and a success first', () => {
    const ids = TEST_OUTCOMES.map((o) => o.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids[0]).toBe('success');
    expect(findOutcome('pending')?.outcome).toEqual({ kind: 'pending' });
  });

  it('maps every magic value to a real outcome', () => {
    for (const id of [...Object.values(MAGIC_VPAS), ...Object.values(MAGIC_CARDS)]) expect(findOutcome(id)).toBeDefined();
  });

  it('lets magic VPAs and cards win over the pressed button', () => {
    expect(resolveOutcome({ outcomeId: 'success', method: 'upi', vpa: ' Failure@SandPay ' }).id).toBe('insufficient_funds');
    expect(resolveOutcome({ outcomeId: 'success', method: 'upi', vpa: 'pending@sandpay' }).id).toBe('pending');
    expect(resolveOutcome({ outcomeId: 'success', method: 'card', cardNumber: '4000 0000 0000 0002' }).id).toBe('insufficient_funds');
  });

  it('ignores magic values for other methods and unknown buttons', () => {
    expect(resolveOutcome({ outcomeId: 'bank_down', method: 'card', vpa: 'failure@sandpay' }).id).toBe('bank_down');
    expect(resolveOutcome({ outcomeId: 'nope', method: 'netbanking' }).id).toBe('success');
  });
});
