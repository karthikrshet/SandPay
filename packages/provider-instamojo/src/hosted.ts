// Instamojo's payment page (the request's longurl). Afterwards the customer returns to
// redirect_url with payment_id, payment_status (Credit or Failed) and payment_request_id.
import type { Engine } from '@sandpay/core';
import type { OutcomeOdds } from '@sandpay/gateway-kit';
import { redirectTo, registerHostedCheckout, sendResultPage } from '@sandpay/hosted';
import type { FastifyInstance } from 'fastify';
import { paymentId } from './serializers.ts';

export interface InstamojoHostedOptions {
  engine: Engine;
  merchantName: string;
  odds?: () => OutcomeOdds | null;
  random?: { next(): number };
}

export async function instamojoHosted(app: FastifyInstance, options: InstamojoHostedOptions): Promise<void> {
  const { engine } = options;
  await registerHostedCheckout(app, {
    gateway: 'instamojo',
    engine,
    resolve(token) {
      const order = engine.findOrderByReference('instamojo', token);
      return order ? { order, reference: order.receipt ?? token, merchantName: options.merchantName } : null;
    },
    complete({ order, payment, reply }) {
      const target = order.meta?.redirect_url;
      if (!target) return sendResultPage(reply, payment);
      const url = new URL(target);
      url.searchParams.set('payment_id', paymentId(payment));
      url.searchParams.set('payment_status', payment.status === 'failed' ? 'Failed' : payment.status === 'created' ? 'Pending' : 'Credit');
      url.searchParams.set('payment_request_id', order.receipt ?? '');
      return redirectTo(reply, url.toString());
    },
    ...(options.odds && { odds: options.odds }),
    ...(options.random && { random: options.random }),
  });
}
