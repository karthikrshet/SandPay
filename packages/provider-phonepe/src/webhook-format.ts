// Domain events → PhonePe S2S callbacks. Order callbacks fire when an order completes or
// an attempt fails; refund callbacks when a refund is accepted, completes or fails.
import type { AnyEvent, Engine, Order, Payment, Refund, WebhookFormat } from '@sandpay/core';
import { toRefundId } from './ids.ts';
import { paymentDetail, refundState, serializeOrderStatus } from './serializers.ts';
import { serializeSubscriptionOrder } from './subscriptions.ts';
import { authorizationForSecret } from './signatures.ts';

export const PHONEPE_EVENTS = ['checkout.order.completed', 'checkout.order.failed', 'pg.refund.accepted', 'pg.refund.completed', 'pg.refund.failed', 'subscription.setup.order.completed', 'subscription.setup.order.failed', 'subscription.redemption.order.completed', 'subscription.redemption.order.failed'] as const;

const TYPES: Record<(typeof PHONEPE_EVENTS)[number], string> = {
  'checkout.order.completed': 'CHECKOUT_ORDER_COMPLETED',
  'checkout.order.failed': 'CHECKOUT_ORDER_FAILED',
  'pg.refund.accepted': 'PG_REFUND_ACCEPTED',
  'pg.refund.completed': 'PG_REFUND_COMPLETED',
  'pg.refund.failed': 'PG_REFUND_FAILED',
  'subscription.setup.order.completed': 'SUBSCRIPTION_SETUP_ORDER_COMPLETED',
  'subscription.setup.order.failed': 'SUBSCRIPTION_SETUP_ORDER_FAILED',
  'subscription.redemption.order.completed': 'SUBSCRIPTION_REDEMPTION_ORDER_COMPLETED',
  'subscription.redemption.order.failed': 'SUBSCRIPTION_REDEMPTION_ORDER_FAILED',
};

export function phonepeWebhookFormat(engine: Engine, merchantId: string): WebhookFormat {
  const orderMessage = (name: (typeof PHONEPE_EVENTS)[number], order: Order) => {
    const status = serializeOrderStatus(order, engine.listPayments({ orderId: order.id }), { details: false, nowMs: engine.clock.now() });
    return { name, payload: { type: TYPES[name], event: name, payload: { merchantId, merchantOrderId: order.receipt, ...status } } };
  };
  const refundMessage = (name: (typeof PHONEPE_EVENTS)[number], refund: Refund, payment: Payment) => {
    const order = payment.orderId ? engine.findOrder(payment.orderId) : undefined;
    return {
      name,
      payload: {
        type: TYPES[name],
        event: name,
        payload: {
          merchantId,
          merchantRefundId: refund.receipt,
          originalMerchantOrderId: order?.receipt ?? null,
          refundId: toRefundId(refund.id),
          state: refundState(refund),
          amount: refund.amount,
          timestamp: (refund.processedAt ?? refund.createdAt) * 1000,
          paymentDetails: [{ ...paymentDetail(payment), amount: refund.amount, state: refundState(refund) }],
        },
      },
    };
  };
  // Autopay setup and redemption orders get subscription events instead of checkout ones.
  const subscriptionMessage = (event: AnyEvent) => {
    if (event.type !== 'payment.captured' && event.type !== 'payment.failed' && event.type !== 'order.paid') return undefined;
    const order = event.type === 'order.paid' ? event.data.order : event.data.payment.orderId ? engine.findOrder(event.data.payment.orderId) : undefined;
    const kind = order?.meta?.kind;
    if (!order || (kind !== 'mandate' && kind !== 'mandate_debit')) return undefined;
    if (event.type === 'order.paid') return null;
    const stage = kind === 'mandate' ? 'setup' : 'redemption';
    const name = `subscription.${stage}.order.${event.type === 'payment.captured' ? 'completed' : 'failed'}` as (typeof PHONEPE_EVENTS)[number];
    return { name, payload: { type: TYPES[name], event: name, payload: { merchantId, merchantOrderId: kind === 'mandate' ? order.meta?.setupOrderId : order.receipt, ...serializeSubscriptionOrder(engine, engine.getOrder(order.id), engine.clock.now()) } } };
  };
  return {
    events: PHONEPE_EVENTS,
    format(event: AnyEvent) {
      const subscription = subscriptionMessage(event);
      if (subscription !== undefined) return subscription;
      switch (event.type) {
        case 'order.paid':
          return orderMessage('checkout.order.completed', event.data.order);
        case 'payment.failed': {
          const order = event.data.payment.orderId ? engine.findOrder(event.data.payment.orderId) : undefined;
          return order && order.status !== 'paid' ? orderMessage('checkout.order.failed', order) : null;
        }
        case 'refund.created':
          return refundMessage('pg.refund.accepted', event.data.refund, event.data.payment);
        case 'refund.processed':
          return refundMessage('pg.refund.completed', event.data.refund, event.data.payment);
        case 'refund.failed':
          return refundMessage('pg.refund.failed', event.data.refund, event.data.payment);
        default:
          return null;
      }
    },
    headers(_rawBody, secret, _eventId, options) {
      return { 'content-type': 'application/json', ...(options?.signed === false ? {} : { authorization: authorizationForSecret(secret) }) };
    },
  };
}

