import { createEngine, type AnyEvent } from '@sandpay/core';
import { describe, expect, it } from 'vitest';
import { juspayWebhookFormat } from './webhook-format.ts';

describe('Juspay webhooks', () => {
  it('sends order events with Basic auth', () => {
    const engine = createEngine({ seed: 'jp-wh', config: { refundDelaySeconds: { normal: 0, optimum: 0 } } });
    const format = juspayWebhookFormat(engine, 'sandpay_test');
    const names: string[] = [];
    engine.subscribe((event: AnyEvent) => {
      const m = format.format(event);
      if (m) names.push(m.name);
    });
    const order = engine.createOrder({ amount: 1000, receipt: 'JP-W', gateway: 'juspay' });
    engine.attemptPayment({ orderId: order.id, method: 'upi', outcome: { kind: 'fail', error: { code: 'x', description: 'd', source: 'bank', step: 's', reason: 'r' } } });
    const paid = engine.attemptPayment({ orderId: order.id, method: 'upi', outcome: { kind: 'success' } });
    engine.createRefund(paid.id, { receipt: 'U' });
    expect(names).toEqual(['ORDER_FAILED', 'ORDER_SUCCEEDED', 'ORDER_REFUNDED']);
    expect(format.headers('{}', 'user:pass', 'e')).toEqual({ 'content-type': 'application/json', authorization: `Basic ${Buffer.from('user:pass').toString('base64')}` });
  });
});
