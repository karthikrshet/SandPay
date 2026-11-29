// Domain events → PayU webhooks. PayU posts the same urlencoded fields as the surl/furl
// return (integrity comes from the reverse `hash` field, not a header), and a separate
// refund webhook when a refund settles.
import type { AnyEvent, Engine, WebhookFormat } from '@sandpay/core';
import { istDateTime, numericId } from '@sandpay/gateway-kit';
import { requestOf, responseFields } from './serializers.ts';

export const PAYU_EVENTS = ['payment.success', 'payment.failure', 'refund.success', 'refund.failure'] as const;

export function payuWebhookFormat(engine: Engine, salt: (key: string) => string | undefined): WebhookFormat {
  const form = (name: string, fields: Record<string, string>) => ({ name, payload: fields, rawBody: new URLSearchParams(fields).toString() });
  return {
    events: PAYU_EVENTS,
    format(event: AnyEvent) {
      switch (event.type) {
        case 'payment.captured':
        case 'payment.failed': {
          const order = event.data.payment.orderId ? engine.findOrder(event.data.payment.orderId) : undefined;
          if (!order) return null;
          const fields = responseFields(order, event.data.payment, salt(requestOf(order).key) ?? '');
          return form(event.type === 'payment.captured' ? 'payment.success' : 'payment.failure', fields);
        }
        case 'refund.processed':
        case 'refund.failed': {
          const { refund } = event.data;
          const status = event.type === 'refund.processed' ? 'success' : 'failure';
          return form(`refund.${status}`, {
            mihpayid: numericId(refund.paymentId, 11),
            request_id: numericId(refund.id, 9),
            bank_arn: status === 'success' ? numericId(`arn_${refund.id}`, 12) : '',
            settled_at: istDateTime(refund.processedAt ?? refund.createdAt),
            amount: (refund.amount / 100).toFixed(2),
            action: 'refund',
            status,
            token: refund.receipt ?? '',
          });
        }
        default:
          return null;
      }
    },
    headers() {
      return { 'content-type': 'application/x-www-form-urlencoded' };
    },
  };
}
