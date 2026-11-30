import { createEngine, type AnyEvent } from '@sandpay/core';
import { describe, expect, it } from 'vitest';
import { buildTestApp, DEMO } from './test-helpers.ts';
import { paypalWebhookFormat } from './webhook-format.ts';

describe('PayPal webhooks', () => {
  it('sends capture and refund events', () => {
    const engine = createEngine({ seed: 'pp-wh', config: { refundDelaySeconds: { normal: 0, optimum: 0 } } });
    const format = paypalWebhookFormat(engine, () => 'http://localhost:4010', 'WH', 's');
    const names: string[] = [];
    engine.subscribe((event: AnyEvent) => {
      const m = format.format(event);
      if (m) names.push(m.name);
    });
    const order = engine.createOrder({ amount: 1000, currency: 'USD', autoCapture: true, gateway: 'paypal' });
    const paid = engine.attemptPayment({ orderId: order.id, method: 'wallet', outcome: { kind: 'success' } });
    engine.createRefund(paid.id, {});
    expect(names).toEqual(['PAYMENT.CAPTURE.COMPLETED', 'PAYMENT.CAPTURE.REFUNDED']);
  });

  it('verifies its own transmissions through verify-webhook-signature', async () => {
    const { api, engine } = await buildTestApp();
    const format = paypalWebhookFormat(engine, () => 'http://localhost:4010', DEMO.extra.webhookId, DEMO.secret);
    const event = { id: 'WH-1', event_type: 'PAYMENT.CAPTURE.COMPLETED', resource: { id: 'C1' } };
    const body = JSON.stringify(event);
    const h = format.headers(body, 'ignored', 'evt');
    const verify = (webhook_event: unknown) => api('POST', '/v1/notifications/verify-webhook-signature', { auth_algo: h['paypal-auth-algo'], cert_url: h['paypal-cert-url'], transmission_id: h['paypal-transmission-id'], transmission_sig: h['paypal-transmission-sig'], transmission_time: h['paypal-transmission-time'], webhook_id: DEMO.extra.webhookId, webhook_event });
    expect((await verify(event)).json()).toEqual({ verification_status: 'SUCCESS' });
    expect((await verify({ ...event, id: 'WH-2' })).json()).toEqual({ verification_status: 'FAILURE' });
  });
});
