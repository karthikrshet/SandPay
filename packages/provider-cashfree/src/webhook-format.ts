// Domain events → Cashfree webhooks (version 2023-08-01): payment success, failure and
// user-dropped events per attempt, and refund status events.
import type { AnyEvent, Engine, Order, Payment, Refund, WebhookFormat } from '@sandpay/core';
import { paiseToRupees } from '@sandpay/gateway-kit';
import { istTime } from './format.ts';
import { serializeLink } from './links.ts';
import { customerOf, serializePayment, serializeRefund, tagsOf } from './serializers.ts';
import { serializeSubscription, serializeSubscriptionPayment } from './subscriptions.ts';
import { webhookSignature } from './signatures.ts';

export const CASHFREE_EVENTS = ['PAYMENT_SUCCESS_WEBHOOK', 'PAYMENT_FAILED_WEBHOOK', 'PAYMENT_USER_DROPPED_WEBHOOK', 'REFUND_STATUS_WEBHOOK', 'SUBSCRIPTION_STATUS_CHANGED', 'SUBSCRIPTION_PAYMENT_SUCCESS', 'SUBSCRIPTION_PAYMENT_FAILED', 'PAYMENT_LINK_EVENT'] as const;

export const WEBHOOK_VERSION = '2023-08-01';

export function cashfreeWebhookFormat(engine: Engine, publicUrl: () => string = () => ''): WebhookFormat {
  const paymentMessage = (type: (typeof CASHFREE_EVENTS)[number], payment: Payment, order: Order | undefined, at: number) => {
    if (!order) return null;
    const { payment_gateway_details, payment_offers, ...rest } = serializePayment(payment, order);
    const customer = customerOf(order);
    return {
      name: type,
      payload: {
        data: {
          order: { order_id: order.receipt, order_amount: paiseToRupees(order.amount), order_currency: order.currency, order_tags: tagsOf(order) },
          payment: rest,
          customer_details: { customer_name: customer.customer_name ?? null, customer_id: customer.customer_id, customer_email: customer.customer_email ?? null, customer_phone: customer.customer_phone },
          payment_gateway_details,
          payment_offers,
        },
        event_time: istTime(Math.floor(at / 1000)),
        type,
      },
    };
  };
  const refundMessage = (refund: Refund, payment: Payment, at: number) => {
    const order = payment.orderId ? engine.findOrder(payment.orderId) : undefined;
    if (!order) return null;
    return { name: 'REFUND_STATUS_WEBHOOK', payload: { data: { refund: serializeRefund(refund, order) }, event_time: istTime(Math.floor(at / 1000)), type: 'REFUND_STATUS_WEBHOOK' } };
  };
  const orderOf = (payment: Payment) => (payment.orderId ? engine.findOrder(payment.orderId) : undefined);
  const message = (type: string, data: object, at: number) => ({ name: type, payload: { data, event_time: istTime(Math.floor(at / 1000)), type } });
  // Subscriptions and payment links have their own events instead of the payment ones.
  const recurring = (event: AnyEvent) => {
    if (event.type !== 'payment.captured' && event.type !== 'payment.failed') return undefined;
    const order = orderOf(event.data.payment);
    if (order?.meta?.kind === 'mandate') return message('SUBSCRIPTION_STATUS_CHANGED', { subscription_details: serializeSubscription(engine, order, publicUrl()) }, event.at);
    if (order?.meta?.kind === 'mandate_debit') {
      const mandate = order.meta.mandate ? engine.findOrder(order.meta.mandate) : undefined;
      return mandate ? message(event.type === 'payment.captured' ? 'SUBSCRIPTION_PAYMENT_SUCCESS' : 'SUBSCRIPTION_PAYMENT_FAILED', { payment_details: serializeSubscriptionPayment(engine, mandate, order) }, event.at) : null;
    }
    if (order?.meta?.kind === 'link') return event.type === 'payment.captured' ? message('PAYMENT_LINK_EVENT', serializeLink(engine, engine.getOrder(order.id), publicUrl()), event.at) : null;
    return undefined;
  };
  return {
    events: CASHFREE_EVENTS,
    format(event: AnyEvent) {
      const special = recurring(event);
      if (special !== undefined) return special;
      switch (event.type) {
        case 'payment.captured':
          return paymentMessage('PAYMENT_SUCCESS_WEBHOOK', event.data.payment, orderOf(event.data.payment), event.at);
        case 'payment.failed':
          return paymentMessage(event.data.payment.error?.reason === 'payment_cancelled' ? 'PAYMENT_USER_DROPPED_WEBHOOK' : 'PAYMENT_FAILED_WEBHOOK', event.data.payment, orderOf(event.data.payment), event.at);
        case 'refund.processed':
        case 'refund.failed':
          return refundMessage(event.data.refund, event.data.payment, event.at);
        default:
          return null;
      }
    },
    headers(rawBody, secret, _eventId, options) {
      const timestamp = String(engine.clock.now());
      return {
        'content-type': 'application/json',
        'x-webhook-timestamp': timestamp,
        'x-webhook-version': WEBHOOK_VERSION,
        ...(options?.signed === false ? {} : { 'x-webhook-signature': webhookSignature(timestamp, rawBody, secret) }),
      };
    },
  };
}
