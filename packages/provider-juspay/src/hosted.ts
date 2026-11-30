// Juspay's payment page. Afterwards the customer returns to return_url with order_id,
// status, status_id and an HMAC-SHA256 signature made with the response key.
import type { Engine } from '@sandpay/core';
import type { OutcomeOdds } from '@sandpay/gateway-kit';
import { redirectTo, registerHostedCheckout, sendResultPage } from '@sandpay/hosted';
import type { FastifyInstance } from 'fastify';
import { orderStatus, STATUS_IDS } from './serializers.ts';
import { returnSignature } from './signature.ts';

export interface JuspayHostedOptions {
  engine: Engine;
  responseKey: string;
  merchantName: string;
  odds?: () => OutcomeOdds | null;
  random?: { next(): number };
}

export async function juspayHosted(app: FastifyInstance, options: JuspayHostedOptions): Promise<void> {
  const { engine } = options;
  await registerHostedCheckout(app, {
    gateway: 'juspay',
    engine,
    resolve(token) {
      const order = token.startsWith('ordeh_') ? engine.findOrder(`order_${token.slice(6)}`) : undefined;
      return order?.gateway === 'juspay' ? { order, reference: order.receipt ?? token, merchantName: options.merchantName } : null;
    },
    complete({ order, payment, reply }) {
      const target = order.meta?.return_url;
      if (!target) return sendResultPage(reply, payment);
      const status = orderStatus(order, payment);
      const params: Record<string, string> = { order_id: order.receipt ?? '', status, status_id: String(STATUS_IDS[status]) };
      const url = new URL(target);
      for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
      url.searchParams.set('signature', returnSignature(params, options.responseKey));
      url.searchParams.set('signature_algorithm', 'HMAC-SHA256');
      return redirectTo(reply, url.toString());
    },
    ...(options.odds && { odds: options.odds }),
    ...(options.random && { random: options.random }),
  });
}
