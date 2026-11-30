import { createEngine, type AnyEvent } from '@sandpay/core';
import { describe, expect, it } from 'vitest';
import { airpayWebhookFormat } from './webhook-format.ts';

describe('Airpay IPN', () => {
  it('posts the response fields for payment results', () => {
    const engine = createEngine({ seed: 'ap-wh' });
    const format = airpayWebhookFormat(engine, () => ({ mercid: 'M', username: 'u', password: 'p', secret: 's' }));
    const sent: { name: string; rawBody?: string }[] = [];
    engine.subscribe((event: AnyEvent) => {
      const m = format.format(event);
      if (m) sent.push(m);
    });
    const order = engine.createOrder({ amount: 1000, receipt: 'AP-W', gateway: 'airpay', meta: { mercid: 'M' } });
    engine.attemptPayment({ orderId: order.id, method: 'card', outcome: { kind: 'success' } });
    expect(sent.map((s) => s.name)).toEqual(['200']);
    expect(sent[0]?.rawBody).toContain('TRANSACTIONID=AP-W');
  });
});
