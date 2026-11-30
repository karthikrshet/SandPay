// Domain events → Plural webhooks: JSON { event_type, data } signed Standard Webhooks style
// (webhook-id, webhook-timestamp, webhook-signature).
import type { AnyEvent, Engine, Order, WebhookFormat } from '@sandpay/core';
import { pluralOrderId, serializeOrder, serializeRefund } from './serializers.ts';
import { webhookSignature } from './signing.ts';

export const PINELABS_EVENTS = ['ORDER_PROCESSED', 'ORDER_FAILED', 'REFUND_PROCESSED', 'REFUND_FAILED'] as const;

export function pinelabsWebhookFormat(engine: Engine, merchantId: string): WebhookFormat {
  const orderOf = (id: string | null): Order | undefined => (id ? engine.findOrder(id) : undefined);
  const orderEvent = (name: string, order: Order) => ({ name, payload: { event_type: name, data: serializeOrder(order, engine.listPayments({ orderId: order.id }), merchantId) } });
  return {
    events: PINELABS_EVENTS,
    format(event: AnyEvent) {
      switch (event.type) {
        case 'order.paid':
          return orderEvent('ORDER_PROCESSED', event.data.order);
        case 'payment.failed': {
          const order = orderOf(event.data.payment.orderId);
          return order && order.status !== 'paid' ? orderEvent('ORDER_FAILED', order) : null;
        }
        case 'refund.processed':
        case 'refund.failed': {
          const order = orderOf(event.data.payment.orderId);
          if (!order) return null;
          const name = event.type === 'refund.processed' ? 'REFUND_PROCESSED' : 'REFUND_FAILED';
          return { name, payload: { event_type: name, data: { ...serializeRefund(event.data.refund, order, merchantId), parent_order_id: pluralOrderId(order) } } };
        }
        default:
          return null;
      }
    },
    headers(rawBody, secret, eventId, options) {
      const timestamp = String(Math.floor(engine.clock.now() / 1000));
      return { 'content-type': 'application/json', 'webhook-id': eventId, 'webhook-timestamp': timestamp, ...(options?.signed === false ? {} : { 'webhook-signature': webhookSignature(eventId, timestamp, rawBody, secret) }) };
    },
  };
}
