// Domain events → CCAvenue's server-to-server notification: the same encResp the browser
// carries, posted urlencoded. Integrity comes from the encryption with the working key.
import type { AnyEvent, Engine, WebhookFormat } from '@sandpay/core';
import { encrypt, toParams } from './crypto.ts';
import { responseFields, statusOf } from './serializers.ts';

export const CCAVENUE_EVENTS = ['Success', 'Failure', 'Aborted'] as const;

export function ccavenueWebhookFormat(engine: Engine, keyFor: (accessCode: string) => string | undefined): WebhookFormat {
  return {
    events: CCAVENUE_EVENTS,
    format(event: AnyEvent) {
      if (event.type !== 'payment.captured' && event.type !== 'payment.failed') return null;
      const order = event.data.payment.orderId ? engine.findOrder(event.data.payment.orderId) : undefined;
      const key = order ? keyFor(order.meta?.accessCode ?? '') : undefined;
      if (!order || !key) return null;
      const fields = { encResp: encrypt(toParams(responseFields(order, event.data.payment)), key), orderNo: order.receipt ?? '' };
      return { name: statusOf(event.data.payment), payload: fields, rawBody: new URLSearchParams(fields).toString() };
    },
    headers() {
      return { 'content-type': 'application/x-www-form-urlencoded' };
    },
  };
}
