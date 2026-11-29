// Cashfree's checkout: the JS SDK opens a page for a payment_session_id. SandPay serves it
// at /_sandpay/pay/cashfree/<session> and returns the customer to order_meta.return_url,
// with {order_id} replaced, as Cashfree does.
import type { Engine } from '@sandpay/core';
import type { OutcomeOdds } from '@sandpay/gateway-kit';
import { redirectTo, registerHostedCheckout, sendResultPage } from '@sandpay/hosted';
import type { FastifyInstance } from 'fastify';
import { findBySession } from './routes.ts';
import { orderStatus } from './serializers.ts';

export interface CashfreeHostedOptions {
  engine: Engine;
  merchantName: string;
  odds?: () => OutcomeOdds | null;
  random?: { next(): number };
}

export const returnUrlFor = (template: string, orderId: string): string => template.replaceAll('{order_id}', encodeURIComponent(orderId));

export async function cashfreeHosted(app: FastifyInstance, options: CashfreeHostedOptions): Promise<void> {
  const { engine } = options;
  await registerHostedCheckout(app, {
    gateway: 'cashfree',
    engine,
    resolve(session) {
      const order = findBySession(engine, session);
      if (!order) return null;
      const state = orderStatus(order, engine.now());
      if (state === 'EXPIRED' || state === 'TERMINATED') return null;
      return { order, reference: order.receipt ?? order.id, merchantName: options.merchantName };
    },
    complete({ order, payment, reply }) {
      const template = order.meta?.returnUrl;
      return template ? redirectTo(reply, returnUrlFor(template, order.receipt ?? '')) : sendResultPage(reply, payment);
    },
    ...(options.odds && { odds: options.odds }),
    ...(options.random && { random: options.random }),
  });
}
