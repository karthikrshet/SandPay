import { createEngine, type AnyEvent } from '@sandpay/core';
import { describe, expect, it } from 'vitest';
import { verifyStripeSignature } from './signature.ts';
import { stripeWebhookFormat } from './webhook-format.ts';

describe('Stripe webhooks', () => {
  it('emits Stripe events for sessions, intents and refunds', () => {
    const engine = createEngine({ seed: 'st-wh', config: { refundDelaySeconds: { normal: 0, optimum: 0 } } });
    const format = stripeWebhookFormat(engine, (id) => `http://pay/${id}`, 'whsec_x');
    const sent: { name: string; payload: unknown }[] = [];
    engine.subscribe((event: AnyEvent) => {
      const m = format.format(event);
      if (m) sent.push(m);
    });
    const order = engine.createOrder({ amount: 1000, currency: 'USD', receipt: 'cs:1', gateway: 'stripe', meta: { kind: 'session', confirmed: '1' } });
    const paid = engine.attemptPayment({ orderId: order.id, method: 'card', outcome: { kind: 'success' } });
    engine.createRefund(paid.id, {});
    expect(sent.map((s) => s.name)).toEqual(['payment_intent.succeeded', 'checkout.session.completed', 'charge.refunded']);
    expect(sent[0]?.payload).toMatchObject({ object: 'event', type: 'payment_intent.succeeded', data: { object: { object: 'payment_intent', status: 'succeeded' } } });
    const headers = format.headers('{"id":"evt"}', '', 'evt_1');
    expect(verifyStripeSignature(headers['stripe-signature'] ?? '', '{"id":"evt"}', 'whsec_x', Math.floor(engine.clock.now() / 1000))).toBe(true);
  });
});
