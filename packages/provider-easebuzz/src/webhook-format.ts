// Domain events → Easebuzz webhooks: the same urlencoded fields as the surl/furl post,
// verified by the reverse `hash` field.
import type { AnyEvent, Engine, WebhookFormat } from '@sandpay/core';
import { easepayId, requestOf, responseFields, statusOf } from './serializers.ts';

export const EASEBUZZ_EVENTS = ['success', 'failure', 'userCancelled', 'refund'] as const;

export function easebuzzWebhookFormat(engine: Engine, salt: (key: string) => string | undefined): WebhookFormat {
  return {
    events: EASEBUZZ_EVENTS,
    format(event: AnyEvent) {
      if (event.type === 'refund.processed') {
        const { refund, payment } = event.data;
        const fields = { refund_id: `R${refund.id.slice(5)}`, merchant_refund_id: refund.receipt ?? '', easebuzz_id: easepayId(payment), refund_status: 'refunded', refund_amount: (refund.amount / 100).toFixed(2) };
        return { name: 'refund', payload: fields, rawBody: new URLSearchParams(fields).toString() };
      }
      if (event.type !== 'payment.captured' && event.type !== 'payment.failed') return null;
      const order = event.data.payment.orderId ? engine.findOrder(event.data.payment.orderId) : undefined;
      if (!order) return null;
      const fields = responseFields(order, event.data.payment, salt(requestOf(order).key ?? '') ?? '');
      delete fields.surl;
      delete fields.furl;
      return { name: statusOf(event.data.payment), payload: fields, rawBody: new URLSearchParams(fields).toString() };
    },
    headers() {
      return { 'content-type': 'application/x-www-form-urlencoded' };
    },
  };
}
