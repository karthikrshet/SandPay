// Domain events → BillDesk webhooks: the transaction or refund object as a JWS body
// (content-type application/jose), signed with the merchant's client secret.
import type { AnyEvent, Engine, WebhookFormat } from '@sandpay/core';
import type { GatewayCredential } from '@sandpay/gateway-kit';
import { signJws } from './jws.ts';
import { clientIdOf } from './routes.ts';
import { serializeRefund, serializeTransaction } from './serializers.ts';

export const BILLDESK_EVENTS = ['TRANSACTION', 'REFUND'] as const;

export function billdeskWebhookFormat(engine: Engine, credential: (mercid: string) => GatewayCredential | undefined): WebhookFormat {
  return {
    events: BILLDESK_EVENTS,
    format(event: AnyEvent) {
      if (event.type !== 'payment.captured' && event.type !== 'payment.failed' && event.type !== 'refund.processed') return null;
      const order = event.data.payment.orderId ? engine.findOrder(event.data.payment.orderId) : undefined;
      if (!order || order.gateway !== 'billdesk') return null;
      const mercid = order.meta?.mercid ?? '';
      const c = credential(mercid);
      const sign = (payload: object) => signJws(payload, c ? clientIdOf(c) : '', c?.secret ?? '');
      if (event.type === 'refund.processed') {
        const payload = serializeRefund(event.data.refund, order, event.data.payment, mercid);
        return { name: 'REFUND', payload, rawBody: sign(payload) };
      }
      const payload = serializeTransaction(order, event.data.payment, mercid);
      return { name: 'TRANSACTION', payload, rawBody: sign(payload) };
    },
    headers(_rawBody, _secret, eventId) {
      return { 'content-type': 'application/jose', 'bd-traceid': eventId, 'bd-timestamp': String(Math.floor(engine.clock.now() / 1000)) };
    },
  };
}
