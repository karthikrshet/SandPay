// Domain events → Paytm S2S payment notifications: the same params as the browser
// callback, urlencoded, with CHECKSUMHASH computed with the merchant key.
import type { AnyEvent, Engine, WebhookFormat } from '@sandpay/core';
import { generateSignature } from './checksum.ts';
import { callbackParams } from './serializers.ts';

export const PAYTM_EVENTS = ['TXN_SUCCESS', 'TXN_FAILURE'] as const;

export function paytmWebhookFormat(engine: Engine, keyFor: (mid: string) => string | undefined): WebhookFormat {
  return {
    events: PAYTM_EVENTS,
    format(event: AnyEvent) {
      if (event.type !== 'payment.captured' && event.type !== 'payment.failed') return null;
      const order = event.data.payment.orderId ? engine.findOrder(event.data.payment.orderId) : undefined;
      const mid = order?.meta?.mid;
      const key = mid ? keyFor(mid) : undefined;
      if (!order || !mid || !key) return null;
      const params = callbackParams(order, event.data.payment, mid);
      const fields = { ...params, CHECKSUMHASH: generateSignature(params, key) };
      return { name: params.STATUS, payload: fields, rawBody: new URLSearchParams(fields).toString() };
    },
    headers() {
      return { 'content-type': 'application/x-www-form-urlencoded' };
    },
  };
}
