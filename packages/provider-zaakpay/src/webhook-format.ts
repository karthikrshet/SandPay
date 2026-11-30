// Domain events → Zaakpay push notifications: the same checksummed, urlencoded fields as
// the returnUrl post, plus refund notifications.
import type { AnyEvent, Engine, WebhookFormat } from '@sandpay/core';
import { fieldsChecksum } from './checksum.ts';
import { refundStatus, responseFields, txnStatus } from './serializers.ts';

export const ZAAKPAY_EVENTS = ['SUCCESS', 'FAILED', 'CANCELLED', 'REFUND'] as const;

export function zaakpayWebhookFormat(engine: Engine, secret: (merchantIdentifier: string) => string | undefined): WebhookFormat {
  return {
    events: ZAAKPAY_EVENTS,
    format(event: AnyEvent) {
      if (event.type !== 'payment.captured' && event.type !== 'payment.failed' && event.type !== 'refund.processed') return null;
      const order = event.data.payment.orderId ? engine.findOrder(event.data.payment.orderId) : undefined;
      if (!order || order.gateway !== 'zaakpay') return null;
      const mid = order.meta?.merchantIdentifier ?? '';
      if (event.type === 'refund.processed') {
        const { refund } = event.data;
        const base = { merchantIdentifier: mid, orderId: order.receipt ?? order.id, merchantRefId: refund.receipt ?? '', refundAmount: String(refund.amount), refundStatus: refundStatus(refund) };
        const fields = { ...base, checksum: fieldsChecksum(base, secret(mid) ?? '') };
        return { name: 'REFUND', payload: fields, rawBody: new URLSearchParams(fields).toString() };
      }
      const fields = responseFields(order, event.data.payment, mid, secret(mid) ?? '');
      const status = txnStatus(event.data.payment);
      return { name: status === 'CANCELLED' ? 'CANCELLED' : status === 'SUCCESS' ? 'SUCCESS' : 'FAILED', payload: fields, rawBody: new URLSearchParams(fields).toString() };
    },
    headers() {
      return { 'content-type': 'application/x-www-form-urlencoded' };
    },
  };
}
