// Domain events → Juspay webhooks: JSON { id, date_created, event_name, content.order },
// authenticated with HTTP Basic auth using the username:password set on the dashboard
// (the webhook target's secret).
import type { AnyEvent, Engine, Order, WebhookFormat } from '@sandpay/core';
import { serializeOrder } from './serializers.ts';

export const JUSPAY_EVENTS = ['ORDER_SUCCEEDED', 'ORDER_FAILED', 'TXN_CREATED', 'ORDER_REFUNDED', 'ORDER_REFUND_FAILED'] as const;

export function juspayWebhookFormat(engine: Engine, merchantId: string): WebhookFormat {
  const refundsOf = (order: Order) => {
    const ids = new Set(engine.listPayments({ orderId: order.id }).map((p) => p.id));
    return engine.listRefunds().filter((r) => ids.has(r.paymentId));
  };
  const message = (name: (typeof JUSPAY_EVENTS)[number], order: Order, event: AnyEvent) => ({
    name,
    payload: { id: `evt_${event.id.slice(4)}`, date_created: new Date(event.at).toISOString(), event_name: name, content: { order: serializeOrder(order, engine.listPayments({ orderId: order.id }), refundsOf(order), merchantId) } },
  });
  const orderOf = (orderId: string | null) => (orderId ? engine.findOrder(orderId) : undefined);
  return {
    events: JUSPAY_EVENTS,
    format(event: AnyEvent) {
      switch (event.type) {
        case 'order.paid':
          return message('ORDER_SUCCEEDED', event.data.order, event);
        case 'payment.failed': {
          const order = orderOf(event.data.payment.orderId);
          return order && order.status !== 'paid' ? message('ORDER_FAILED', order, event) : null;
        }
        case 'payment.created': {
          const order = orderOf(event.data.payment.orderId);
          return order ? message('TXN_CREATED', order, event) : null;
        }
        case 'refund.processed':
        case 'refund.failed': {
          const order = orderOf(event.data.payment.orderId);
          return order ? message(event.type === 'refund.processed' ? 'ORDER_REFUNDED' : 'ORDER_REFUND_FAILED', order, event) : null;
        }
        default:
          return null;
      }
    },
    headers(_rawBody, secret, _eventId, options) {
      return { 'content-type': 'application/json', ...(options?.signed === false ? {} : { authorization: `Basic ${Buffer.from(secret).toString('base64')}` }) };
    },
  };
}
