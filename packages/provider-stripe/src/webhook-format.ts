// Domain events → Stripe Event objects, signed with Stripe-Signature (t=…,v1=…).
import type { AnyEvent, Engine, Order, WebhookFormat } from '@sandpay/core';
import { serializeCharge, serializeIntent, serializeRefund, serializeSession } from './serializers.ts';
import { stripeSignature } from './signature.ts';

export const STRIPE_EVENTS = ['payment_intent.succeeded', 'payment_intent.payment_failed', 'payment_intent.canceled', 'checkout.session.completed', 'charge.refunded', 'refund.failed'] as const;
export const STRIPE_API_VERSION = '2024-06-20';

export function stripeWebhookFormat(engine: Engine, payUrl: (id: string) => string, fallbackSecret: string): WebhookFormat {
  const orderOf = (id: string | null): Order | undefined => {
    const order = id ? engine.findOrder(id) : undefined;
    return order?.gateway === 'stripe' ? order : undefined;
  };
  const envelope = (event: AnyEvent, type: string, object: unknown) => ({
    name: type,
    payload: { id: `evt_3SP${event.id.slice(4)}`, object: 'event', api_version: STRIPE_API_VERSION, created: Math.floor(event.at / 1000), data: { object }, livemode: false, pending_webhooks: 1, request: { id: null, idempotency_key: null }, type },
  });
  return {
    events: STRIPE_EVENTS,
    format(event: AnyEvent) {
      switch (event.type) {
        case 'payment.captured': {
          const order = orderOf(event.data.payment.orderId);
          return order ? envelope(event, 'payment_intent.succeeded', serializeIntent(order, engine.listPayments({ orderId: order.id }), payUrl(''))) : null;
        }
        case 'order.paid': {
          const order = orderOf(event.data.order.id);
          return order?.meta?.kind === 'session' ? envelope(event, 'checkout.session.completed', serializeSession(order, engine.listPayments({ orderId: order.id }), '', Math.floor(event.at / 1000))) : null;
        }
        case 'payment.failed': {
          const order = orderOf(event.data.payment.orderId);
          return order ? envelope(event, 'payment_intent.payment_failed', serializeIntent(order, engine.listPayments({ orderId: order.id }), payUrl(''))) : null;
        }
        case 'refund.processed': {
          const order = orderOf(event.data.payment.orderId);
          return order ? envelope(event, 'charge.refunded', serializeCharge(order, engine.getPayment(event.data.payment.id))) : null;
        }
        case 'refund.failed': {
          const order = orderOf(event.data.payment.orderId);
          return order ? envelope(event, 'refund.failed', serializeRefund(event.data.refund, order, event.data.payment)) : null;
        }
        default:
          return null;
      }
    },
    headers(rawBody, secret, _eventId, options) {
      const timestamp = Math.floor(engine.clock.now() / 1000);
      return { 'content-type': 'application/json; charset=utf-8', 'user-agent': 'Stripe/1.0 (+https://stripe.com/docs/webhooks)', ...(options?.signed === false ? {} : { 'stripe-signature': stripeSignature(rawBody, secret || fallbackSecret, timestamp) }) };
    },
  };
}
