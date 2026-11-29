// PhonePe's hosted checkout: /pay returns a redirectUrl to SandPay's pay page; after the
// attempt the customer is sent to merchantUrls.redirectUrl (a plain GET, as PhonePe does —
// the merchant must call the status API to learn the result).
import type { Engine } from '@sandpay/core';
import type { OutcomeOdds } from '@sandpay/gateway-kit';
import { redirectTo, registerHostedCheckout, sendResultPage } from '@sandpay/hosted';
import type { FastifyInstance } from 'fastify';
import { fromOrderId } from './ids.ts';
import { expireAtMs } from './serializers.ts';

export interface PhonePeHostedOptions {
  engine: Engine;
  merchantName: string;
  odds?: () => OutcomeOdds | null;
  random?: { next(): number };
}

export async function phonepeHosted(app: FastifyInstance, options: PhonePeHostedOptions): Promise<void> {
  const { engine } = options;
  await registerHostedCheckout(app, {
    gateway: 'phonepe',
    engine,
    resolve(token) {
      const id = fromOrderId(token);
      const order = id ? engine.findOrder(id) : undefined;
      if (!order || order.gateway !== 'phonepe') return null;
      // Expired orders cannot be paid, like PhonePe's own page after expireAt.
      if (order.status !== 'paid' && engine.clock.now() >= expireAtMs(order)) return null;
      return { order, reference: order.receipt ?? token, merchantName: options.merchantName };
    },
    complete({ order, payment, reply }) {
      const target = order.meta?.redirectUrl;
      return target ? redirectTo(reply, target) : sendResultPage(reply, payment);
    },
    ...(options.odds && { odds: options.odds }),
    ...(options.random && { random: options.random }),
  });
}
