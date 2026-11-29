import { createEngine, type AnyEvent } from '@sandpay/core';
import { describe, expect, it } from 'vitest';
import { payuWebhookFormat } from './webhook-format.ts';

describe('PayU webhooks', () => {
  it('posts urlencoded payment and refund webhooks', () => {
    const engine = createEngine({ seed: 'payu-wh', config: { refundDelaySeconds: { normal: 0, optimum: 0 } } });
    const format = payuWebhookFormat(engine, () => 'salt');
    const messages: { name: string; rawBody?: string }[] = [];
    engine.subscribe((event: AnyEvent) => {
      const message = format.format(event);
      if (message) messages.push(message);
    });
    const order = engine.createOrder({ amount: 1000, receipt: 'TXN1', gateway: 'payu', meta: { key: 'k', amount: '10.00', productinfo: 'p', firstname: 'f', email: 'e@x.in' } });
    const payment = engine.attemptPayment({ orderId: order.id, method: 'upi', outcome: { kind: 'success' } });
    engine.createRefund(payment.id, { receipt: 'tok-1' });
    expect(messages.map((m) => m.name)).toEqual(['payment.success', 'refund.success']);
    const fields = new URLSearchParams(messages[0]?.rawBody);
    expect(fields.get('txnid')).toBe('TXN1');
    expect(fields.get('hash')).toMatch(/^[0-9a-f]{128}$/);
    expect(new URLSearchParams(messages[1]?.rawBody).get('token')).toBe('tok-1');
    expect(format.headers('', '', '')).toEqual({ 'content-type': 'application/x-www-form-urlencoded' });
  });
});
