import { createEngine, createManualClock } from '@sandpay/core';
import { describe, expect, it } from 'vitest';
import { isDue, resolveDuePayments, scheduleNotes } from './resolutions.ts';

const setup = () => {
  const engine = createEngine({ seed: 'resolve', clock: createManualClock(Date.UTC(2026, 10, 29)) });
  const pending = (outcome: string, after: number) =>
    engine.attemptPayment({ orderId: engine.createOrder({ amount: 100, gateway: 'cashfree' }).id, method: 'upi', outcome: { kind: 'pending' }, notes: scheduleNotes(engine.now() + after, outcome) });
  return { engine, pending };
};

describe('scheduled payment resolutions', () => {
  it('resolves payments only once they are due', () => {
    const { engine, pending } = setup();
    const ok = pending('success', 5);
    const failed = pending('insufficient_funds', 10);
    expect(resolveDuePayments(engine)).toEqual([]);
    engine.advanceTime(5_000);
    expect(resolveDuePayments(engine).map((p) => p.id)).toEqual([ok.id]);
    engine.advanceTime(5_000);
    expect(resolveDuePayments(engine)[0]).toMatchObject({ id: failed.id, status: 'failed' });
    expect(engine.getPayment(ok.id).status).toBe('captured');
  });

  it('leaves unscheduled and "pending" schedules alone', () => {
    const { engine, pending } = setup();
    const forever = pending('pending', 0);
    engine.attemptPayment({ orderId: engine.createOrder({ amount: 100 }).id, method: 'upi', outcome: { kind: 'pending' } });
    expect(resolveDuePayments(engine)).toEqual([]);
    expect(isDue(forever, engine.now())).toBe(true);
    expect(engine.getPayment(forever.id).status).toBe('created');
  });
});
