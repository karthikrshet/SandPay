// Domain events → Instamojo webhooks: an urlencoded form posted to the request's `webhook`
// URL (and any target), signed with `mac` = HMAC-SHA1 of the sorted values with the salt.
import type { AnyEvent, Engine, WebhookFormat } from '@sandpay/core';
import { paiseToRupeeString } from '@sandpay/gateway-kit';
import { webhookMac } from './mac.ts';
import { paymentId } from './serializers.ts';

export const INSTAMOJO_EVENTS = ['Credit', 'Failed'] as const;

export function instamojoWebhookFormat(engine: Engine, salt: string, base: () => string): WebhookFormat {
  return {
    events: INSTAMOJO_EVENTS,
    format(event: AnyEvent) {
      if (event.type !== 'payment.captured' && event.type !== 'payment.failed') return null;
      const { payment } = event.data;
      const order = payment.orderId ? engine.findOrder(payment.orderId) : undefined;
      if (!order) return null;
      const m = order.meta ?? {};
      const status = event.type === 'payment.captured' ? 'Credit' : 'Failed';
      const fields: Record<string, string> = {
        amount: paiseToRupeeString(payment.amount),
        buyer: m.email ?? '',
        buyer_name: m.buyer_name ?? '',
        buyer_phone: m.phone ?? '',
        currency: payment.currency,
        fees: status === 'Credit' ? paiseToRupeeString(Math.round(payment.amount * 0.02)) : '0.00',
        longurl: `${base()}/@sandpay/${order.receipt ?? ''}/`,
        payment_id: paymentId(payment),
        payment_request_id: order.receipt ?? '',
        purpose: m.purpose ?? '',
        shorturl: '',
        status,
      };
      fields.mac = webhookMac(fields, salt);
      return { name: status, payload: fields, rawBody: new URLSearchParams(fields).toString() };
    },
    headers() {
      return { 'content-type': 'application/x-www-form-urlencoded' };
    },
  };
}
