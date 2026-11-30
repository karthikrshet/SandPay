// Domain events → PayPal webhook events, with PAYPAL-TRANSMISSION-* headers. Verify them
// with POST /v1/notifications/verify-webhook-signature (see signature.ts).
import { randomUUID } from 'node:crypto';
import type { AnyEvent, Engine, Order, WebhookFormat } from '@sandpay/core';
import { paypalId } from './ids.ts';
import { serializeCapture, serializeRefund } from './serializers.ts';
import { AUTH_ALGO, transmissionSignature } from './signature.ts';

export const PAYPAL_EVENTS = ['PAYMENT.CAPTURE.COMPLETED', 'PAYMENT.CAPTURE.DECLINED', 'PAYMENT.CAPTURE.PENDING', 'PAYMENT.CAPTURE.REFUNDED'] as const;

// PayPal signs with its own key, not a per-endpoint secret, so SandPay signs with the
// REST app's secret whatever secret the webhook target has.
export function paypalWebhookFormat(engine: Engine, base: () => string, webhookId: string, signingSecret: string): WebhookFormat {
  const orderOf = (id: string | null): Order | undefined => {
    const order = id ? engine.findOrder(id) : undefined;
    return order?.gateway === 'paypal' ? order : undefined;
  };
  const envelope = (event: AnyEvent, type: string, summary: string, resourceType: string, resource: unknown) => ({
    name: type,
    payload: { id: `WH-${paypalId(event.id, 8)}-${paypalId(`${event.id}:2`, 17)}`, event_version: '1.0', create_time: new Date(event.at).toISOString(), resource_type: resourceType, resource_version: '2.0', event_type: type, summary, resource },
  });
  return {
    events: PAYPAL_EVENTS,
    format(event: AnyEvent) {
      switch (event.type) {
        case 'payment.captured':
        case 'payment.failed': {
          const order = orderOf(event.data.payment.orderId);
          if (!order) return null;
          const declined = event.type === 'payment.failed';
          if (declined && event.data.payment.error?.reason === 'payment_cancelled') return null;
          return envelope(event, declined ? 'PAYMENT.CAPTURE.DECLINED' : 'PAYMENT.CAPTURE.COMPLETED', declined ? 'Payment declined' : `Payment completed for ${order.currency} ${(order.amount / 100).toFixed(2)}`, 'capture', serializeCapture(order, event.data.payment, base()));
        }
        case 'refund.processed': {
          const order = orderOf(event.data.payment.orderId);
          return order ? envelope(event, 'PAYMENT.CAPTURE.REFUNDED', 'A payment was refunded', 'refund', serializeRefund(event.data.refund, order, event.data.payment, base())) : null;
        }
        default:
          return null;
      }
    },
    headers(rawBody, _targetSecret, _eventId, options) {
      const id = randomUUID();
      const time = new Date(engine.clock.now()).toISOString();
      return {
        'content-type': 'application/json',
        'paypal-transmission-id': id,
        'paypal-transmission-time': time,
        'paypal-auth-algo': AUTH_ALGO,
        'paypal-auth-version': 'v2',
        'paypal-cert-url': `${base()}/_sandpay/paypal/cert`,
        ...(options?.signed === false ? {} : { 'paypal-transmission-sig': transmissionSignature(id, time, webhookId, rawBody, signingSecret) }),
      };
    },
  };
}
