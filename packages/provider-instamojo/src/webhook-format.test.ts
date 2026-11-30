import { createEngine, type AnyEvent } from '@sandpay/core';
import { describe, expect, it } from 'vitest';
import { verifyWebhookMac } from './mac.ts';
import { instamojoWebhookFormat } from './webhook-format.ts';

describe('Instamojo webhooks', () => {
  it('posts MAC-signed forms for credits and failures', () => {
    const engine = createEngine({ seed: 'mojo-wh' });
    const format = instamojoWebhookFormat(engine, 'salt', () => 'http://localhost:4010');
    const bodies: string[] = [];
    engine.subscribe((event: AnyEvent) => {
      const m = format.format(event);
      if (m?.rawBody) bodies.push(m.rawBody);
    });
    const order = engine.createOrder({ amount: 4900, receipt: 'req1', gateway: 'instamojo', meta: { purpose: 'Seat', email: 'a@x.in' } });
    engine.attemptPayment({ orderId: order.id, method: 'upi', outcome: { kind: 'fail', error: { code: 'x', description: 'd', source: 'bank', step: 's', reason: 'r' } } });
    engine.attemptPayment({ orderId: order.id, method: 'upi', outcome: { kind: 'success' } });
    const [failed, credit] = bodies.map((b) => Object.fromEntries(new URLSearchParams(b)));
    expect(failed?.status).toBe('Failed');
    expect(credit).toMatchObject({ status: 'Credit', amount: '49.00', payment_request_id: 'req1', purpose: 'Seat' });
    expect(verifyWebhookMac(credit ?? {}, 'salt')).toBe(true);
  });
});
