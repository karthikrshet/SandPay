import { createEngine, type AnyEvent } from '@sandpay/core';
import { describe, expect, it } from 'vitest';
import { verifyWebhook } from './signing.ts';
import { pinelabsWebhookFormat } from './webhook-format.ts';

describe('Plural webhooks', () => {
  it('sends order and refund events signed Standard Webhooks style', () => {
    const engine = createEngine({ seed: 'pl-wh', config: { refundDelaySeconds: { normal: 0, optimum: 0 } } });
    const format = pinelabsWebhookFormat(engine, 'MID');
    const names: string[] = [];
    engine.subscribe((event: AnyEvent) => {
      const m = format.format(event);
      if (m) names.push(m.name);
    });
    const order = engine.createOrder({ amount: 1000, receipt: 'PL-W', gateway: 'pinelabs' });
    const paid = engine.attemptPayment({ orderId: order.id, method: 'upi', outcome: { kind: 'success' } });
    engine.createRefund(paid.id, { receipt: 'R' });
    expect(names).toEqual(['ORDER_PROCESSED', 'REFUND_PROCESSED']);
    const headers = format.headers('{"a":1}', 'secret', 'evt_1');
    expect(verifyWebhook(headers, '{"a":1}', 'secret')).toBe(true);
  });
});
