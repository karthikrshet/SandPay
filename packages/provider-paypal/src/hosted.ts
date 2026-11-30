// PayPal's approval page. Afterwards the buyer returns to return_url?token=<order id>&PayerID=…
// or, if they cancel, to cancel_url?token=<order id>.
import type { Engine } from '@sandpay/core';
import type { OutcomeOdds } from '@sandpay/gateway-kit';
import { redirectTo, registerHostedCheckout, sendResultPage } from '@sandpay/hosted';
import type { FastifyInstance } from 'fastify';
import { payerId, paypalOrderId } from './ids.ts';
import { findPaypalOrder } from './routes.ts';
import { orderStatus } from './serializers.ts';

export interface PaypalHostedOptions {
  engine: Engine;
  merchantName: string;
  odds?: () => OutcomeOdds | null;
  random?: { next(): number };
}

export async function paypalHosted(app: FastifyInstance, options: PaypalHostedOptions): Promise<void> {
  const { engine } = options;
  await registerHostedCheckout(app, {
    gateway: 'paypal',
    engine,
    resolve(token) {
      const order = findPaypalOrder(engine, token);
      if (!order) return null;
      const status = orderStatus(order, engine.listPayments({ orderId: order.id }));
      return status === 'CREATED' || status === 'PAYER_ACTION_REQUIRED' ? { order, reference: order.receipt ?? token, merchantName: options.merchantName } : null;
    },
    complete({ order, payment, reply }) {
      const cancelled = payment.error?.reason === 'payment_cancelled';
      const target = cancelled ? order.meta?.cancel_url : order.meta?.return_url;
      if (!target) return sendResultPage(reply, payment);
      const url = new URL(target);
      url.searchParams.set('token', paypalOrderId(order));
      if (!cancelled) url.searchParams.set('PayerID', payerId(order));
      return redirectTo(reply, url.toString());
    },
    ...(options.odds && { odds: options.odds }),
    ...(options.random && { random: options.random }),
  });
}
