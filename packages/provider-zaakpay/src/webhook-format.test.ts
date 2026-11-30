import { createEngine, type AnyEvent } from '@sandpay/core';
import { describe, expect, it } from 'vitest';
import { zaakpayWebhookFormat } from './webhook-format.ts';

describe('Zaakpay push notifications', () => {
  it('pushes success and refund notifications as form bodies', () => {
    const engine = createEngine({ seed: 'zp-wh', config: { refundDelaySeconds: { normal: 0, optimum: 0 } } });
    const format = zaakpayWebhookFormat(engine, () => 'secret');
    const sent: { name: string; rawBody?: string }[] = [];
    engine.subscribe((event: AnyEvent) => {
      const m = format.format(event);
      if (m) sent.push(m);
    });
    const order = engine.createOrder({ amount: 1000, receipt: 'ZP-W', gateway: 'zaakpay', meta: { merchantIdentifier: 'MID' } });
    const paid = engine.attemptPayment({ orderId: order.id, method: 'netbanking', outcome: { kind: 'success' } });
    engine.createRefund(paid.id, { receipt: 'ZR' });
    expect(sent.map((s) => s.name)).toEqual(['SUCCESS', 'REFUND']);
    expect(sent[0]?.rawBody).toContain('responseCode=100');
    expect(sent[1]?.rawBody).toContain('merchantRefId=ZR');
  });
});
