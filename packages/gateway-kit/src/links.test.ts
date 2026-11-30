import { createEngine, createManualClock } from '@sandpay/core';
import { describe, expect, it } from 'vitest';
import { cancelLink, createLink, findLink, isPayableLink, linkState } from './links.ts';

describe('payment links', () => {
  it('moves from active to paid, and expires or cancels', () => {
    const engine = createEngine({ seed: 'links', clock: createManualClock(Date.UTC(2026, 10, 30)) });
    const link = createLink(engine, 'paytm', { reference: 'L1', amount: 1000, expireAt: engine.now() + 60 });
    expect(findLink(engine, 'paytm', 'L1')?.id).toBe(link.id);
    expect(findLink(engine, 'payu', 'L1')).toBeUndefined();
    expect(linkState(engine, link)).toBe('active');
    engine.attemptPayment({ orderId: link.id, method: 'upi', outcome: { kind: 'success' } });
    expect(linkState(engine, engine.getOrder(link.id))).toBe('paid');
    const other = createLink(engine, 'paytm', { reference: 'L2', amount: 1000, expireAt: engine.now() + 60 });
    engine.advanceTime(61_000);
    expect(linkState(engine, other)).toBe('expired');
    const third = createLink(engine, 'paytm', { reference: 'L3', amount: 1000 });
    expect(isPayableLink(engine, cancelLink(engine, third))).toBe(false);
  });
});
