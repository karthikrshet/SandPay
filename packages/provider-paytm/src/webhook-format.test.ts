import { createEngine, type AnyEvent } from '@sandpay/core';
import { describe, expect, it } from 'vitest';
import { verifySignature } from './checksum.ts';
import { paytmWebhookFormat } from './webhook-format.ts';

describe('Paytm S2S notifications', () => {
  it('posts signed urlencoded params for successes and failures', () => {
    const engine = createEngine({ seed: 'paytm-wh' });
    const format = paytmWebhookFormat(engine, () => 'SandPayPaytmKey1');
    const messages: { name: string; rawBody?: string }[] = [];
    engine.subscribe((event: AnyEvent) => {
      const message = format.format(event);
      if (message) messages.push(message);
    });
    const order = engine.createOrder({ amount: 100, receipt: 'O1', gateway: 'paytm', meta: { mid: 'SANDPAYTEST0000001' } });
    engine.attemptPayment({ orderId: order.id, method: 'upi', outcome: { kind: 'fail', error: { code: 'x', description: 'd', source: 'customer', step: 's', reason: 'payment_cancelled' } } });
    engine.attemptPayment({ orderId: order.id, method: 'upi', outcome: { kind: 'success' } });
    expect(messages.map((m) => m.name)).toEqual(['TXN_FAILURE', 'TXN_SUCCESS']);
    const params = Object.fromEntries(new URLSearchParams(messages[1]?.rawBody));
    expect(verifySignature(params, 'SandPayPaytmKey1', params.CHECKSUMHASH)).toBe(true);
    expect(format.headers('', '', '')).toEqual({ 'content-type': 'application/x-www-form-urlencoded' });
  });

  it('skips orders without a known MID', () => {
    const engine = createEngine();
    const format = paytmWebhookFormat(engine, () => undefined);
    const order = engine.createOrder({ amount: 100, gateway: 'paytm', meta: { mid: 'X' } });
    engine.attemptPayment({ orderId: order.id, method: 'upi', outcome: { kind: 'success' } });
    expect(engine.events.map((e) => format.format(e)).filter(Boolean)).toEqual([]);
  });
});
