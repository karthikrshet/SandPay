import { createEngine, createManualClock } from '@sandpay/core';
import { describe, expect, it } from 'vitest';
import { chaosForEvent, eventFaults, failChaosRefunds, orderOfEvent } from './chaos.ts';

const setup = (chaos?: string) => {
  const engine = createEngine({ seed: 'chaos', clock: createManualClock(0), config: { refundDelaySeconds: { normal: 5, optimum: 1 } } });
  const order = engine.createOrder({ amount: 1000, gateway: 'cashfree', ...(chaos && { meta: { chaos } }) });
  const payment = engine.attemptPayment({ orderId: order.id, method: 'upi', outcome: { kind: 'success' } });
  return { engine, order, payment };
};

describe('server chaos', () => {
  it('finds the order behind order, payment and refund events', () => {
    const { engine, order, payment } = setup('duplicate_webhook');
    engine.createRefund(payment.id, { amount: 100 });
    for (const event of engine.events) expect(orderOfEvent(engine, event)?.id).toBe(order.id);
    expect(chaosForEvent(engine, engine.events.at(-1) ?? engine.events[0]!)).toBe('duplicate_webhook');
  });

  it('maps presets to dispatcher faults', () => {
    const faults = (chaos: string) => {
      const { engine } = setup(chaos);
      return eventFaults(engine, engine.events.at(-1)!);
    };
    expect(faults('missing_webhook')).toEqual({ drop: true });
    expect(faults('duplicate_webhook')).toEqual({ duplicate: true });
    expect(faults('late_webhook')).toEqual({ delayMs: 15_000 });
    expect(faults('pending')).toEqual({});
  });

  it('fails due refunds only on refund_fails orders', () => {
    const chaotic = setup('refund_fails');
    const refund = chaotic.engine.createRefund(chaotic.payment.id);
    expect(failChaosRefunds(chaotic.engine)).toEqual([]);
    (chaotic.engine.clock as ReturnType<typeof createManualClock>).advance(5_000);
    expect(failChaosRefunds(chaotic.engine).map((r) => r.id)).toEqual([refund.id]);
    const calm = setup();
    calm.engine.createRefund(calm.payment.id);
    calm.engine.advanceTime(5_000);
    expect(calm.engine.listRefunds()[0]?.status).toBe('processed');
  });
});
