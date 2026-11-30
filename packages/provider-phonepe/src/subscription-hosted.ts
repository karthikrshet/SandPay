// The PhonePe mandate authorisation page; afterwards the customer returns to redirectUrl.
import type { Engine } from '@sandpay/core';
import { mandateState, type OutcomeOdds } from '@sandpay/gateway-kit';
import { redirectTo, registerHostedCheckout, sendResultPage } from '@sandpay/hosted';
import type { FastifyInstance } from 'fastify';
import { fromOrderId } from './ids.ts';
import { MANDATE_PATH } from './subscriptions.ts';

export async function phonepeSubscriptionHosted(app: FastifyInstance, options: { engine: Engine; merchantName: string; odds?: () => OutcomeOdds | null; random?: { next(): number } }): Promise<void> {
  const { engine } = options;
  await registerHostedCheckout(app, {
    gateway: 'phonepe',
    engine,
    basePath: MANDATE_PATH,
    resolve(token) {
      const order = engine.findOrder(fromOrderId(token) ?? '');
      if (order?.gateway !== 'phonepe' || order.meta?.kind !== 'mandate') return null;
      const state = mandateState(engine, order);
      return state === 'pending' || state === 'failed' ? { order, reference: `AutoPay ${order.receipt ?? ''}`, merchantName: options.merchantName } : null;
    },
    complete({ order, payment, reply }) {
      return order.meta?.redirectUrl ? redirectTo(reply, order.meta.redirectUrl) : sendResultPage(reply, payment);
    },
    ...(options.odds && { odds: options.odds }),
    ...(options.random && { random: options.random }),
  });
}
