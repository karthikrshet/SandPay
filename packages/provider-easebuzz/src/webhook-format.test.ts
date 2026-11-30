import { createEngine, type AnyEvent } from '@sandpay/core';
import { describe, expect, it } from 'vitest';
import { easebuzzWebhookFormat } from './webhook-format.ts';

describe('Easebuzz webhooks', () => {
  it('posts payment and refund webhooks as forms', () => {
    const engine = createEngine({ seed: 'ezb-wh', config: { refundDelaySeconds: { normal: 0, optimum: 0 } } });
    const format = easebuzzWebhookFormat(engine, () => 'S');
    const names: string[] = [];
    const bodies: string[] = [];
    engine.subscribe((event: AnyEvent) => {
      const m = format.format(event);
      if (m) {
        names.push(m.name);
        bodies.push(m.rawBody ?? '');
      }
    });
    const order = engine.createOrder({ amount: 100, receipt: 'EZ-W', gateway: 'easebuzz', meta: { key: 'K', amount: '1.00', surl: 'http://x/s', furl: 'http://x/f' } });
    const payment = engine.attemptPayment({ orderId: order.id, method: 'upi', outcome: { kind: 'success' } });
    engine.createRefund(payment.id, { receipt: 'MR' });
    expect(names).toEqual(['success', 'refund']);
    const fields = new URLSearchParams(bodies[0]);
    expect(fields.get('hash')).toMatch(/^[0-9a-f]{128}$/);
    expect(fields.has('surl')).toBe(false);
    expect(new URLSearchParams(bodies[1]).get('merchant_refund_id')).toBe('MR');
  });
});
