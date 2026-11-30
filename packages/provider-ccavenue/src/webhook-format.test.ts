import { createEngine, type AnyEvent } from '@sandpay/core';
import { describe, expect, it } from 'vitest';
import { decrypt, fromParams } from './crypto.ts';
import { ccavenueWebhookFormat } from './webhook-format.ts';

describe('CCAvenue S2S notifications', () => {
  it('posts encResp encrypted with the working key', () => {
    const engine = createEngine({ seed: 'cc-wh' });
    const format = ccavenueWebhookFormat(engine, () => 'KEY');
    const messages: { name: string; rawBody?: string }[] = [];
    engine.subscribe((event: AnyEvent) => {
      const m = format.format(event);
      if (m) messages.push(m);
    });
    const order = engine.createOrder({ amount: 100, receipt: 'CC-9', gateway: 'ccavenue', meta: { accessCode: 'A' } });
    engine.attemptPayment({ orderId: order.id, method: 'wallet', wallet: 'paytm', outcome: { kind: 'success' } });
    expect(messages.map((m) => m.name)).toEqual(['Success']);
    const fields = Object.fromEntries(new URLSearchParams(messages[0]?.rawBody));
    expect(fields.orderNo).toBe('CC-9');
    expect(fromParams(decrypt(fields.encResp ?? '', 'KEY'))).toMatchObject({ order_status: 'Success', payment_mode: 'Wallet' });
    expect(format.headers('', '', '')).toEqual({ 'content-type': 'application/x-www-form-urlencoded' });
  });
});
