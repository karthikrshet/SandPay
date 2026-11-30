// Domain events → Airpay IPN: the same urlencoded response fields as the return post.
import type { AnyEvent, Engine, WebhookFormat } from '@sandpay/core';
import type { AirpayCredential } from './checksum.ts';
import { responseFields } from './serializers.ts';

export const AIRPAY_EVENTS = ['200', '400', '401'] as const;

export function airpayWebhookFormat(engine: Engine, credential: (mercid: string) => AirpayCredential | undefined): WebhookFormat {
  return {
    events: AIRPAY_EVENTS,
    format(event: AnyEvent) {
      if (event.type !== 'payment.captured' && event.type !== 'payment.failed') return null;
      const order = event.data.payment.orderId ? engine.findOrder(event.data.payment.orderId) : undefined;
      const c = order ? credential(order.meta?.mercid ?? '') : undefined;
      if (!order || order.gateway !== 'airpay' || !c) return null;
      const fields = responseFields(order, event.data.payment, c);
      return { name: fields.TRANSACTIONSTATUS ?? '400', payload: fields, rawBody: new URLSearchParams(fields).toString() };
    },
    headers() {
      return { 'content-type': 'application/x-www-form-urlencoded' };
    },
  };
}
